const $ = selector => document.querySelector(selector)
const repo = 'paralax-agent/paralax-agent.github.io'
const endpoint = 'https://api.github.com/repos/' + repo + '/contents/index.html'
const storageKey = 'paralax.article.draft.v1'

document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="editor.css">')
document.body.insertAdjacentHTML('beforeend', `
  <div id="editor" role="region" aria-label="Article editor">
    <span id="state" role="status"></span>
    <button id="edit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 15 13-13 5 5-13 13-6 1zM14 5l5 5"/></svg>Edit</button>
    <button id="preview"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12Q12-3 23 12Q12 27 1 12Z"/><circle cx="12" cy="12" r="3"/></svg>Preview</button>
    <button id="review">Review <span id="count"></span></button>
    <a href="./" id="exit" aria-label="Exit editor" title="Exit editor"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19"/></svg></a>
  </div>
  <div id="format" hidden>
    <button data-command="bold" aria-label="Bold"><b>B</b></button>
    <button data-command="italic" aria-label="Italic"><i>I</i></button>
    <button id="reset">Reset text</button>
  </div>
  <dialog id="changes" aria-labelledby="review-title">
    <form autocomplete="off"><fieldset>
      <div class="row"><h2 id="review-title">Review changes</h2><button type="button" id="back">Back</button></div>
      <div id="diff"></div>
      <label>Commit message<input id="message" required pattern=".*\\S.*" value="Update Paralax article"></label>
      <label>GitHub token<input id="token" type="password" required pattern="\\S+" autocomplete="off" placeholder="github_pat_…" spellcheck="false"></label>
      <p><a href="https://github.com/settings/personal-access-tokens/new?name=Paralax+editor&amp;target_name=paralax-agent&amp;contents=write" target="_blank" rel="noopener noreferrer">Create a fine-grained token</a> for ${repo} only, with Contents read and write access. Your token won’t be saved.</p>
      <p>This commits to <b>main</b> and publishes the article through GitHub Pages.</p>
      <div id="result" role="alert"></div>
      <div class="row"><button type="button" id="discard">Discard draft</button><button id="send">Commit &amp; publish</button></div>
    </fieldset></form>
  </dialog>
`)

const dialog = $('#changes')
const format = $('#format')
const fields = new Map()
const changes = new Map()
let preview = false
let saved = true
let storedDraft
let active

// Rebuild inline formatting only. Link destinations and special styles can
// come only from the original article, never from pasted or stored markup.
function clean(field, html) {
  const template = document.createElement('template')
  template.innerHTML = html
  const result = document.createElement('div')
  function copy(source, parent) {
    for (const node of source.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        parent.append(node.data)
        continue
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      const tag = node.localName
      if (['style','script','svg','math','iframe','object','template'].includes(tag)) continue
      let mark
      if (['b','strong','i','em','br'].includes(tag) && tag !== field.el.localName) {
        mark = document.createElement(tag)
      } else if (['a','span','code'].includes(tag)) {
        const sourceMark = field.marks.find(item => item.localName === tag &&
          item.getAttribute('href') === node.getAttribute('href') && item.className === node.className)
        mark = sourceMark?.cloneNode(false)
      }
      if (mark) parent.append(mark)
      copy(node, mark || parent)
    }
  }
  copy(template.content, result)
  return result.innerHTML
}

for (const el of document.querySelectorAll('[data-edit]')) {
  const key = el.dataset.edit
  fields.set(key, {key, el, original:el.innerHTML, marks:[...el.querySelectorAll('a,span,code')]})
}

try {
  storedDraft = localStorage.getItem(storageKey)
  const stored = JSON.parse(storedDraft || '{}')
  for (const [key, item] of Object.entries(stored)) {
    const field = fields.get(key)
    if (!field || typeof item?.after !== 'string' || typeof item.before !== 'string') continue
    const after = clean(field, item.after)
    if (after !== field.original) changes.set(key, {before:item.before, after})
  }
} catch {
  saved = false
}

function summary() {
  $('#review').disabled = !changes.size
  $('#count').textContent = changes.size
  $('#state').classList.toggle('saved', saved && changes.size > 0)
  $('#state').textContent = changes.size
    ? saved ? 'Draft saved on this device' : 'Draft only in this tab'
    : preview ? 'Previewing article' : 'Click text to edit'
}

function save() {
  try {
    // A different tab may own a newer draft, even while we are publishing.
    saved = localStorage.getItem(storageKey) === storedDraft
    if (saved) {
      const next = changes.size ? JSON.stringify(Object.fromEntries(changes)) : null
      if (next) localStorage.setItem(storageKey, next)
      else localStorage.removeItem(storageKey)
      storedDraft = next
    }
  } catch {
    saved = false
  }
  summary()
}

window.addEventListener('storage', event => {
  if ((event.key === storageKey || event.key === null) && event.newValue !== storedDraft) {
    saved = false
    summary()
  }
})

window.addEventListener('beforeunload', event => {
  if (!saved && changes.size) {
    event.preventDefault()
    event.returnValue = true
  }
})

function draw(field) {
  const {el, key, original} = field
  const value = changes.get(key)?.after ?? original
  if (el.innerHTML !== value) el.innerHTML = value
  el.classList.toggle('modified', changes.has(key))
  if (el.matches('h2,h3')) $('#toc a[href="#' + el.id + '"]').textContent = el.textContent
}

function mode(next) {
  preview = next
  $('#edit').setAttribute('aria-pressed', !preview)
  $('#preview').setAttribute('aria-pressed', preview)
  for (const field of fields.values()) {
    draw(field)
    if (preview) field.el.removeAttribute('contenteditable')
    else field.el.contentEditable = 'true'
  }
  if (preview) window.renderArticleMath()
  summary()
}

function positionFormat() {
  if (!active) return
  const rect = active.el.getBoundingClientRect()
  format.hidden = rect.bottom < 0 || rect.top > $('#editor').getBoundingClientRect().top
  format.style.left = Math.max(6, Math.min(rect.left, innerWidth - format.offsetWidth - 6)) + 'px'
  format.style.top = Math.max($('#header').getBoundingClientRect().bottom + 5, rect.top - format.offsetHeight - 8) + 'px'
}

for (const field of fields.values()) {
  const {key, el} = field
  el.onfocus = () => {
    if (preview) return
    active = field
    $('#reset').disabled = !changes.has(key)
    if (el.getBoundingClientRect().bottom > $('#editor').getBoundingClientRect().top - 10) {
      el.scrollIntoView({block:'center', behavior:'instant'})
    }
    positionFormat()
  }
  el.onblur = () => {
    if (preview) return
    active = null
    format.hidden = true
    draw(field)
  }
  el.oninput = () => {
    const after = clean(field, el.innerHTML)
    if (after === field.original) changes.delete(key)
    else changes.set(key, {before:changes.get(key)?.before ?? field.original, after})
    el.classList.toggle('modified', changes.has(key))
    $('#reset').disabled = !changes.has(key)
    save()
    positionFormat()
  }
  el.onclick = event => { if (!preview) event.preventDefault() }
  el.ondrop = event => { if (!preview) event.preventDefault() }
  el.onpaste = event => {
    if (preview) return
    event.preventDefault()
    const text = event.clipboardData.getData('text/plain')
    if (!text) return
    for (const [index, line] of text.split(/\r\n?|\n/).entries()) {
      if (index) document.execCommand('insertLineBreak')
      if (line) document.execCommand('insertText', false, line)
    }
  }
  el.onbeforeinput = event => {
    if (event.inputType === 'insertParagraph') {
      event.preventDefault()
      document.execCommand('insertLineBreak')
    } else if (event.inputType.startsWith('format') && !['formatBold','formatItalic'].includes(event.inputType)) {
      event.preventDefault()
    }
  }
}

window.addEventListener('scroll', positionFormat, {passive:true})
window.addEventListener('resize', positionFormat)
format.onmousedown = event => event.preventDefault()
format.onclick = event => {
  if (!active) return
  const button = event.target.closest('button')
  if (button?.dataset.command) document.execCommand(button.dataset.command)
  if (button?.id === 'reset') {
    changes.delete(active.key)
    draw(active)
    button.disabled = true
    save()
    positionFormat()
  }
}
$('#preview').onclick = () => mode(true)
$('#edit').onclick = () => mode(false)
mode(false)

function review() {
  $('#diff').replaceChildren()
  $('#review-title').textContent = changes.size === 1 ? 'Review change' : 'Review ' + changes.size + ' changes'
  $('#result').textContent = ''
  let blocked = false
  for (const [key, change] of changes) {
    const field = fields.get(key)
    const item = document.createElement('section')
    item.innerHTML = `<div class="before" aria-label="Published"></div>
      <div class="after" aria-label="Draft"></div>
      <button type="button">Restore published text</button>`
    item.querySelector('.before').innerHTML = field.original
    const after = item.querySelector('.after')
    after.innerHTML = change.after
    item.querySelector('button').onclick = () => {
      changes.delete(key)
      save()
      mode(preview)
      if (changes.size) review()
      else dialog.close()
    }
    if (!after.textContent.trim()) {
      after.textContent = 'Empty passage. Add text or restore the original before publishing.'
      blocked = true
    } else if (change.before !== field.original) {
      blocked = true
      const keep = document.createElement('button')
      keep.type = 'button'
      keep.textContent = 'Published text changed. Keep my version'
      keep.onclick = () => {
        change.before = field.original
        save()
        review()
      }
      item.prepend(keep)
    }
    $('#diff').append(item)
  }
  $('#send').disabled = blocked
  if (!dialog.open) dialog.showModal()
}

$('#review').onclick = review
$('#back').onclick = () => dialog.close()
$('#discard').onclick = () => {
  changes.clear()
  save()
  mode(preview)
  dialog.close()
}
dialog.onclose = () => { $('#token').value = '' }
dialog.oncancel = event => { if ($('#changes fieldset').disabled) event.preventDefault() }

// Only replace the marked contents. The rest of the latest index.html,
// including scripts, figures and unrelated GitHub edits, stays byte-for-byte intact.
const conflict = 'The article changed on GitHub. Reload to review the latest text alongside your draft.'
function applyChanges(source) {
  const template = document.createElement('template')
  for (const [key, {before, after}] of changes) {
    const field = fields.get(key)
    const marker = ' data-edit="' + key + '">'
    const index = source.indexOf(marker)
    if (index < 0 || source.lastIndexOf(marker) !== index) throw Error(conflict)
    const start = index + marker.length
    const end = source.indexOf('</' + field.el.localName + '>', start)
    if (end < 0) throw Error(conflict)
    template.innerHTML = source.slice(start, end)
    if (template.innerHTML !== before || before !== field.original) throw Error(conflict)
    source = source.slice(0, start) + after + source.slice(end)
  }
  return source
}

async function github(token, options) {
  const response = await fetch(endpoint + (options ? '' : '?ref=main'), {
    ...options, cache:'no-store', redirect:'error',
    headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}
  })
  if (response.status === 409) throw Error(conflict)
  if (!response.ok) throw Error('GitHub returned ' + response.status + '. Check token permissions and branch rules. Your draft is still here.')
  return response.json()
}

$('#changes form').onsubmit = async event => {
  event.preventDefault()
  const token = $('#token').value
  $('#token').value = ''
  const result = $('#result')
  const controls = $('#changes fieldset')
  controls.disabled = true
  result.textContent = 'Checking the latest article…'
  try {
    if (location.origin !== 'https://paralax-agent.github.io') throw Error('Publish from https://paralax-agent.github.io/?edit')
    const file = await github(token)
    const source = new TextDecoder('utf-8', {fatal:true}).decode(
      Uint8Array.from(atob(file.content), c => c.charCodeAt(0)))
    const bytes = new TextEncoder().encode(applyChanges(source))
    result.textContent = 'Committing to main…'
    const {commit} = await github(token, {
      method:'PUT',
      body:JSON.stringify({
        branch:'main', sha:file.sha, message:$('#message').value.trim(),
        content:btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''))
      })
    })
    for (const [key, {after}] of changes) fields.get(key).original = after
    changes.clear()
    save()
    mode(preview)
    dialog.close()
    const link = document.createElement('a')
    link.href = 'https://github.com/' + repo + '/commit/' + commit.sha
    link.textContent = 'Committed ' + commit.sha.slice(0,7)
    link.title = 'GitHub Pages may take a few minutes to update'
    $('#state').replaceChildren(link)
  } catch (error) {
    result.textContent = error.message
  } finally {
    controls.disabled = false
  }
}
