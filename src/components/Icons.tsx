const SYMBOLS: Array<[string, string]> = [
  ['i-chev', 'M4 6.2L8 10.2l4-4'],
  ['i-refresh', 'M13.4 8.6A5.4 5.4 0 1 1 11.9 4.4M13.6 2.6v3.6H10'],
  ['i-folder', 'M1.8 4.2h4.3l1.4 1.5h6.7v6.6H1.8z'],
  ['i-search', 'M10.4 10.4l3.4 3.4M9 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0'],
  ['i-check', 'M3 8.6l3.2 3.2L13 4.8'],
  ['i-alert', 'M8 2.2L14.2 13H1.8zM8 6.4v3.3M8 11.2v.2'],
  ['i-undo', 'M5.8 3.6L2.8 6.6l3 3M2.8 6.6h6.6a3.4 3.4 0 0 1 0 6.8H6.6'],
  ['i-x', 'M3 3l10 10M13 3L3 13'],
]

export function IconSprite() {
  return (
    <svg width={0} height={0} style={{ position: 'absolute' }} aria-hidden focusable={false}>
      {SYMBOLS.map(([id, path]) => (
        <symbol key={id} id={id} viewBox="0 0 16 16">
          <path d={path} />
        </symbol>
      ))}
    </svg>
  )
}

export function Ico({ name }: { name: string }) {
  return (
    <svg className="ico">
      <use href={`#${name}`} />
    </svg>
  )
}
