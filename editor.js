const $ = selector => document.querySelector(selector)
const sections = $('select')
const source = $('textarea')
const frame = $('iframe')
const status = $('footer')
const dialog = $('dialog')
const preview = $('#preview')
const publish = $('#publish')
const repo = 'paralax-agent/paralax-agent.github.io'
const endpoint = 'https://api.github.com/repos/' + repo + '/contents/index.html'
let sha, original, parts
const draft = () => parts.join('')
const changed = () => parts && draft() !== original

window.addEventListener('beforeunload', event => {
  if (changed()) {
    event.preventDefault()
    event.returnValue = true
  }
})

async function load() {
  const response = await fetch(endpoint + '?ref=main', {cache: 'no-store'})
  if (!response.ok) throw Error('GitHub returned ' + response.status)
  const file = await response.json()
  sha = file.sha
  original = new TextDecoder('utf-8', {fatal:true}).decode(
    Uint8Array.from(atob(file.content), c => c.charCodeAt(0)))
  // Keep the exact source between boundaries, including indentation and entities.
  parts = original.split(/(?=^[ \t]*<(?:main |article |h[23] |footer>))/m)
  parts.forEach((part, i) => {
    const heading = part.match(/^\s*<h[23][^>]*>(.*?)<\/h[23]>/)
    const label = heading?.[1] || (i === 0 ? 'Page settings & styles'
      : part.trimStart().startsWith('<main') ? 'Title, authors & cover'
      : part.trimStart().startsWith('<article') ? 'Introduction' : 'Footer & chart scripts')
    sections.add(new Option(label, i))
  })
  sections.selectedIndex = parts.length > 1 ? 1 : 0
  source.value = parts[sections.selectedIndex]
  sections.disabled = preview.disabled = source.disabled = false
  status.textContent = 'Edit the HTML for each section. Changes stay in this tab until you publish.'
}

source.oninput = () => {
  parts[sections.selectedIndex] = source.value
  publish.disabled = !changed()
  status.textContent = changed() ? 'Unpublished changes' : 'No changes'
}

function showPreview() {
  const id = parts[sections.selectedIndex].match(/^\s*<(?:article|h[23]) [^>]*\bid="([^"]+)"/)?.[1]
  const scroll = id ? '<script>addEventListener("load",()=>document.getElementById(' +
    JSON.stringify(id).replaceAll('<','\\u003c') + ')?.scrollIntoView())</script>' : ''
  frame.srcdoc = draft() + scroll
}

sections.onchange = () => {
  source.value = parts[sections.selectedIndex]
  source.scrollTop = 0
  if (!frame.hidden) showPreview()
}
preview.onclick = () => {
  frame.hidden = !frame.hidden
  source.hidden = !frame.hidden
  preview.textContent = frame.hidden ? 'Preview' : 'Edit HTML'
  if (frame.hidden) frame.removeAttribute('srcdoc')
  else showPreview()
}

publish.onclick = () => dialog.showModal()
$('#cancel').onclick = () => dialog.close()
dialog.onclose = () => { $('#token').value = '' }

$('form').onsubmit = async event => {
  event.preventDefault()
  const token = $('#token').value
  $('#token').value = ''
  dialog.close()
  publish.disabled = sections.disabled = source.disabled = preview.disabled = true
  status.textContent = 'Committing to main…'
  const content = draft()
  try {
    const response = await fetch(endpoint, {
      method: 'PUT', redirect: 'error',
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        branch: 'main', sha, message: $('#message').value.trim(),
        content: btoa(Array.from(new TextEncoder().encode(content), b => String.fromCharCode(b)).join(''))
      })
    })
    if (response.status === 409) throw Error('The file changed on GitHub. Copy your edits before reloading and reapplying them.')
    if (!response.ok) throw Error('GitHub returned ' + response.status + '. Check token permissions and branch rules. Your edits are still here.')
    const result = await response.json()
    original = content
    sha = result.content.sha
    const link = document.createElement('a')
    link.href = 'https://github.com/' + repo + '/commit/' + result.commit.sha
    link.textContent = result.commit.sha.slice(0,7)
    status.replaceChildren('Committed ', link, 'GitHub Pages may take a few minutes to update.')
  } catch (error) {
    status.textContent = error.message
  } finally {
    sections.disabled = source.disabled = preview.disabled = false
    publish.disabled = !changed()
  }
}

if (window === window.top) {
  load().catch(error => { status.textContent = 'Could not load index.html. ' + error.message + '. Reload to retry.' })
}
