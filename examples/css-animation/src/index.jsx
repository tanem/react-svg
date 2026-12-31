import './style.css'

import { useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { ReactSVG } from 'react-svg'

const C = () => {
  const svgRef = useRef(null)

  return (
    <>
      <ReactSVG
        afterInjection={(svg) => {
          svgRef.current = svg
        }}
        src="svg.svg"
      />
      <button
        onClick={() => {
          svgRef.current?.classList.add('is-clicked')
        }}
      >
        Animate
      </button>
    </>
  )
}

const container = document.getElementById('root')
const root = createRoot(container)
root.render(<C />)
