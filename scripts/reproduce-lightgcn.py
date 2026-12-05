"""Run a bounded LightGCN reproduction on the authors' Gowalla split."""
import argparse
import hashlib
import time
from pathlib import Path

import numpy as np
import scipy.sparse as sp
import torch
from torch.nn import functional as F


def read_split(path):
    with path.open(encoding="utf-8") as stream:
        rows = [list(map(int, line.split())) for line in stream if line.strip()]
    return {user: set(items) for user, *items in rows}


def evaluate(embeddings, train, test, users, k=20):
    user_embeddings, item_embeddings = embeddings.split([users, len(embeddings) - users])
    discounts = 1 / np.log2(np.arange(2, k + 2))
    recall, ndcg = [], []
    test_users = list(test)
    for start in range(0, len(test_users), 256):
        batch = test_users[start:start + 256]
        scores = user_embeddings[batch] @ item_embeddings.T
        mask = [(index, item) for index, user in enumerate(batch) for item in train.get(user, ())]
        if mask:
            rows, cols = zip(*mask)
            scores[list(rows), list(cols)] = -torch.inf
        for user, ranking in zip(batch, scores.topk(k).indices.tolist()):
            truth = test[user]
            if truth:
                hits = np.array([item in truth for item in ranking])
                recall.append(hits.sum() / len(truth))
                ndcg.append(hits @ discounts / discounts[:min(len(truth), k)].sum())
    return np.mean(recall), np.mean(ndcg)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--batch-size", type=int, default=16384)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--threads", type=int, default=8)
    args = parser.parse_args()
    started = time.perf_counter()
    torch.set_num_threads(args.threads)
    torch.manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    train = read_split(args.data / "train.txt")
    test = read_split(args.data / "test.txt")
    users = max(train.keys() | test.keys()) + 1
    items = max(max(values, default=-1) for values in [*train.values(), *test.values()]) + 1
    pairs = np.array([(user, item) for user, values in train.items() for item in sorted(values)])
    print(f"users={users} items={items} train={len(pairs)} test={sum(map(len, test.values()))}", flush=True)
    for name in ("train.txt", "test.txt"):
        print(f"{name} sha256={hashlib.sha256((args.data / name).read_bytes()).hexdigest()}", flush=True)

    training = sp.csr_matrix((np.ones(len(pairs), dtype=np.float32), pairs.T), shape=(users, items))
    adjacency = sp.bmat([[None, training], [training.T, None]], format="csr")
    degree = np.asarray(adjacency.sum(axis=1)).ravel()
    normalization = sp.diags(1 / np.sqrt(np.maximum(degree, 1)))
    normalized = (normalization @ adjacency @ normalization).tocsr()
    normalized.sort_indices()
    # The graph is explicitly symmetric, so the backward multiply can reuse its CSR layout.
    graph = torch.sparse_csr_tensor(normalized.indptr, normalized.indices, normalized.data, size=normalized.shape)

    class Propagation(torch.autograd.Function):
        @staticmethod
        def forward(ctx, values):
            return graph @ values

        @staticmethod
        def backward(ctx, gradient):
            return graph @ gradient.contiguous()

    weights = torch.nn.Parameter(torch.empty(users + items, 64))
    torch.nn.init.xavier_uniform_(weights)
    optimizer = torch.optim.Adam([weights], lr=0.001)

    def propagate():
        layer = weights
        combined = layer
        for _ in range(3):
            layer = Propagation.apply(layer)
            combined = combined + layer
        return combined / 4

    for epoch in range(1, args.epochs + 1):
        losses = []
        order = rng.permutation(len(pairs))
        for start in range(0, len(pairs), args.batch_size):
            batch = order[start:start + args.batch_size]
            user, positive = pairs[batch].T
            negative = rng.integers(items, size=len(batch))
            for index, current_user in enumerate(user):
                while negative[index] in train[current_user]:
                    negative[index] = rng.integers(items)
            positive, negative = positive + users, negative + users
            embeddings = propagate()
            ranking = (embeddings[user] * (embeddings[positive] - embeddings[negative])).sum(dim=1)
            penalty = sum(weights[indices].square().sum() for indices in (user, positive, negative)) / (2 * len(user))
            loss = F.softplus(-ranking).mean() + 1e-4 * penalty
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            losses.append(loss.item())
        print(f"Epoch {epoch} [train] BPR loss={np.mean(losses):.6f} elapsed={time.perf_counter()-started:.2f}s", flush=True)

    with torch.no_grad():
        recall, ndcg = evaluate(propagate(), train, test, users)
    print(f"Epoch {args.epochs} [test] Recall@20={recall:.8f} NDCG@20={ndcg:.8f} elapsed={time.perf_counter()-started:.2f}s", flush=True)


if __name__ == "__main__":
    main()
