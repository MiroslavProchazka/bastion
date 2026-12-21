const ticks = Array.from(
  { length: 120 },
  (_, i) =>
    `<path d="M0 -120v${i % 5 ? 5 : 12}" transform="rotate(${i * 3})" stroke="${i % 5 ? '#907859' : '#ffce87'}" stroke-width="${i % 5 ? 1 : 2}"/>`,
).join('')
const bolts = Array.from(
  { length: 12 },
  (_, i) =>
    `<g transform="rotate(${i * 30 + 15})"><circle cy="-142" r="5.6" fill="#060708" stroke="#424448"/><circle cy="-142" r="4.3" fill="url(#metal)"/><path d="M-2 -144l4 4" stroke="#08080a" stroke-width="2"/></g>`,
).join('')
const rings = Array.from(
  { length: 24 },
  (_, i) =>
    `<circle fill="none" r="${64 + 1.45 * i}" stroke="#e9dcc6" stroke-opacity="${i % 3 ? 0.026 : 0.06}" stroke-width=".8"/>`,
).join('')
const orbital = `<svg class="orbital" aria-hidden="true" viewBox="0 0 600 500" fill="none">
 <defs>
 <linearGradient id="metal" x1="0" x2=".8" y1="0" y2="1"><stop stop-color="#f8cc8d"/><stop offset=".14" stop-color="#968369"/><stop offset=".32" stop-color="#3d3f43"/><stop offset=".51" stop-color="#0e0e0f"/><stop offset=".74" stop-color="#35373d"/><stop offset="1" stop-color="#77706a"/></linearGradient>
 <radialGradient id="enamel" cx=".28" cy=".03" r="1"><stop stop-color="#46433e"/><stop offset=".43" stop-color="#242427"/><stop offset=".9" stop-color="#101114"/><stop offset="1" stop-color="#090a0d"/></radialGradient>
 <linearGradient id="gold" x2="1" y2="1"><stop stop-color="#ffe2a9"/><stop offset=".25" stop-color="#ffbf59"/><stop offset=".48" stop-color="#e99c39"/><stop offset=".8" stop-color="#ffcf73"/><stop offset="1" stop-color="#985823"/></linearGradient>
 <radialGradient id="glow"><stop stop-color="#ffbf5b" stop-opacity=".21"/><stop offset="1" stop-color="#ffbf5b" stop-opacity="0"/></radialGradient>
 <filter id="depth" x="-80%" y="-80%" width="260%" height="260%"><feDropShadow dx="3" dy="14" stdDeviation="13" flood-color="#000" flood-opacity=".86"/></filter>
 </defs>
 <g transform="translate(300 249)">
 <circle r="248" fill="url(#glow)"/>
 <circle r="224" stroke="#f7b955" stroke-opacity=".35" stroke-dasharray="2 8"/>
 <circle r="193" stroke="#fff" stroke-opacity=".09"/>
 <ellipse rx="293" ry="138" transform="rotate(-29)" stroke="#ffbf60" stroke-opacity=".24"/>
 <g class="revolve"><circle cy="-224" r="4" fill="#ffca71"/><circle cy="-224" r="10" fill="#ffca71" opacity=".14"/><circle cy="224" r="3" fill="#94bbff"/></g>
 <g filter="url(#depth)"><circle cy="6" r="157" fill="#090a0d"/><circle r="157" fill="url(#metal)"/><circle r="154" fill="#090a0c"/><circle r="151" fill="url(#enamel)" stroke="#77726a"/><circle r="133" stroke="#f2bc63" stroke-opacity=".35"/>${bolts}
 <circle r="128" fill="#090a0c" stroke="url(#gold)" stroke-width="2.5"/><g class="wheel">${ticks}</g><path d="M-5 -130H5L0 -121Z" fill="#ffd391"/>
 <circle r="104" fill="url(#metal)" filter="url(#depth)"/><circle r="100" fill="url(#enamel)"/>${rings}
 <circle r="65" stroke="#eecc90" stroke-opacity=".38" fill="#111215"/><circle r="59" stroke="#040405" stroke-width="4" fill="url(#enamel)"/>
 <g transform="translate(-51 -51) scale(3.2)"><path fill="url(#gold)" fill-rule="evenodd" d="M6 27V9l3-2 3 2V5h8v4l3-2 3 2v18H6z M13.5 27V20a2.5 2.5 0 0 1 5 0V27Z"/></g></g></g></svg>`
export function art(v, escape) {
  return `<div class="art ${v?.stage || ''}">${orbital}
 <div class="person you"><img src="/you.jpg" alt=""><div><b>Ty</b><small>Vlastník</small></div></div>
 <div class="person them"><img src="/contact.jpg" alt=""><div><b>${escape(v?.person || 'Anna')}</b><small>${v ? 'Tvůj kontakt' : 'Ukázka kontaktu'}</small></div></div>
 </div>`
}
