/** Keep the detail in the gutters. Both sides share one family of Bézier curves. */
const curves = Array.from({ length: 23 }, (_, i) => {
  const t = i / 22
  return [
    `M -30 ${170 + 260 * t}`,
    `C 140 ${110 + 510 * t}, 190 ${640 - 330 * t}, 340 ${376 - 95 * t}`,
    `S 510 ${80 + 130 * t}, 660 ${130 + 50 * t}`,
  ].join(' ')
})

function Current({ side }: { side: 'left' | 'right' }) {
  return (
    <svg className={side} viewBox="0 0 600 900" preserveAspectRatio="none">
      <g fill="none" stroke="currentColor" strokeWidth="0.8">
        {curves.map(d => <path key={d} d={d} vectorEffect="non-scaling-stroke" />)}
      </g>
      <g fill="currentColor" className="signal-points">
        <circle cx="55" cy="140" r="2" />
        <circle cx="225" cy="218" r="3" />
        <circle cx="76" cy="478" r="4" />
        <circle cx="171" cy="554" r="1.8" />
        <circle cx="289" cy="486" r="2.5" />
        <circle cx="123" cy="681" r="3" />
        <circle cx="208" cy="807" r="2" />
      </g>
    </svg>
  )
}

export default function ParticleBackground() {
  return (
    <div className="signal-background" aria-hidden="true">
      <Current side="left" />
      <Current side="right" />
    </div>
  )
}
