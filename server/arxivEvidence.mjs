import {parse} from 'parse5'
import {elements} from './paperLookup.mjs'

const tag = node => node?.tagName || ''
const attr = (node,name) => node?.attrs?.find(item=>item.name===name)?.value
function text(node) {
  if (node.nodeName==='#text') return node.value
  if (tag(node)==='math') return attr(node,'alttext') || ''
  if (['script','style','sup','button'].includes(tag(node)) || attr(node,'class')?.includes('ltx_cite')) return ''
  return (node.childNodes || []).map(text).join('')
}
const clean = node => text(node).replace(/\s+/g,' ').trim()
const heading = section => (section.childNodes || []).find(node=>/^h[1-6]$/.test(tag(node)))
const experiment = /experiments?|experimental (?:setup|settings?|results)|evaluation|实验|评测/i
const ignore = /related work|future work|limitations|compared methods|references|相关工作|局限/i
const datasetCaption = /(?:dataset|data set|数据集).*(?:statistic|summary|overview|统计|概况)|(?:statistic|summary|overview|统计|概况).*(?:dataset|data set|experimented data|数据集)/i
const directUse = /\b(?:we|our (?:experiments|evaluation|models?))\b[\s\S]{0,130}\b(?:use|used|evaluate|evaluated|train|trained|experiment|experiments|conduct|test|report|run)\b|^datasets?\s*[:：]|\bdatasets?\b.{0,300}\b(?:are|were) used to (?:evaluate|train|test|benchmark)\b/i
const disqualifier = /\b(?:not|never|without|unavailable|unsupported|instead of|future|planned|could|may)\b|\b(?:use|copy|reuse|quote)\s+(?:the\s+)?results\s+(?:from|in|of)\b|不支持|未使用/i

export function inspectArxivExperiments(html, condition, contains) {
  for (const node of elements(parse(html))) {
    if (!['p','tr'].includes(tag(node))) continue
    const sections = []
    let figure
    for (let parent=node.parentNode; parent; parent=parent.parentNode) {
      if (tag(parent)==='section') sections.push(parent)
      if (tag(parent)==='figure' && attr(parent,'id')) figure=parent
      else if (!figure && tag(parent)==='table' && attr(parent,'id')) figure=parent
    }
    const headings = sections.map(heading).filter(Boolean).map(clean)
    if (!headings.some(value=>experiment.test(value)) || headings.some(value=>ignore.test(value))) continue
    const section = sections.find(item=>attr(item,'id'))
    const sectionTitle = headings[0] || ''
    if (tag(node)==='tr') {
      if (!figure || condition.scope.length) continue
      const caption = [...elements(figure)].find(item=>['caption','figcaption'].includes(tag(item)))
      const captionText = caption && clean(caption)
      const cells = (node.childNodes || []).filter(item=>['td','th'].includes(tag(item))).map(clean)
      if (captionText && datasetCaption.test(captionText) && cells.some(cell=>cell.toLowerCase()===condition.label.toLowerCase())) {
        return {quote:(captionText+' · '+cells.join(' | ')).slice(0,300), location:captionText.slice(0,120),
          anchor:attr(figure,'id')}
      }
      continue
    }
    for (const sentence of clean(node).split(/(?<=[.!?])\s+/)) {
      if (directUse.test(sentence) && !disqualifier.test(sentence) &&
          contains(sentence,condition.label) && condition.scope.every(term=>contains(sentence,term))) {
        const start = Math.max(0,sentence.toLowerCase().indexOf(condition.label.toLowerCase())-160)
        return {quote:sentence.slice(start,start+300), location:sectionTitle, anchor:attr(section,'id')}
      }
    }
  }
  return null
}
