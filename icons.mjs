import { readFileSync, writeFileSync } from 'node:fs'
const ids =
  'arrow-right shield-check circle-play flask-conical info users-round key-round user-round check chevron-right chevron-down plus vault eye eye-off play arrow-up-right history scan-line activity circle-check timer file-lock-2 mail arrow-down-left download file-check-2 book-open refresh-cw x file-code-2 circle'.split(
    ' ',
  )
const symbols = ids.map((id) => {
  const svg = readFileSync('node_modules/lucide-static/icons/' + id + '.svg', 'utf8')
  return (
    '<symbol id="' +
    id +
    '" viewBox="0 0 24 24">' +
    svg.split('stroke-linejoin="round"')[1].split('</svg>')[0].replace(/^\s*>/, '') +
    '</symbol>'
  )
})
writeFileSync('public/icons.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + symbols.join('') + '</svg>')
