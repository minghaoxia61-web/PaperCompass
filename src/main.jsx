import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { AppStateProvider } from './lib/store.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppStateProvider>
      <App />
    </AppStateProvider>
  </React.StrictMode>,
)
