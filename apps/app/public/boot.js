// Runs before the app, so it stays ES5: it must also work on browsers too old for the app.
;(function () {
  var root = document.documentElement
  try {
    var saved = JSON.parse(localStorage.getItem('tawi.settings') || '{}')
    if (saved.textSize && saved.textSize !== 'base') root.setAttribute('data-text', saved.textSize)
    if (saved.theme && saved.theme !== 'system') root.setAttribute('data-theme', saved.theme)
    if (saved.reducedMotion) root.setAttribute('data-motion', 'reduced')
    if (saved.simpleMode === true) root.setAttribute('data-simple', '')
    // oxlint-disable-next-line no-unused-vars -- ES5 needs the binding
  } catch (e) {
    // Private mode can block storage; the defaults are fine.
  }
  var supported =
    'HTMLElement' in window &&
    'showPopover' in HTMLElement.prototype &&
    'indexedDB' in window &&
    'structuredClone' in window
  if (supported) return
  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('old-browser').hidden = false
    document.getElementById('old-browser-copy').onclick = function () {
      var field = document.createElement('input')
      field.value = location.origin
      document.body.appendChild(field)
      field.select()
      document.execCommand('copy')
      document.body.removeChild(field)
      this.textContent = 'Link copied'
    }
  })
})()
