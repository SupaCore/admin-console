// Hard stop for the static boot loader (index.html): if the app
// bundle never mounts (stale cache, failed chunk), replace the
// spinner with an explanation + Reload after 10s instead of
// trapping the user. Once React mounts, .boot-loader is gone and
// this is a no-op. External file, not inline: the nginx CSP is
// script-src 'self' with no inline allowance.
setTimeout(function () {
  var el = document.querySelector('.boot-loader')
  if (!el) return
  el.setAttribute('role', 'alert')
  el.textContent = ''
  var message = document.createElement('p')
  message.className = 'boot-loading'
  message.textContent =
    'This is taking too long. The page did not finish loading, so we stopped waiting.'
  var button = document.createElement('button')
  button.className = 'boot-reload'
  button.type = 'button'
  button.textContent = 'Reload page'
  button.addEventListener('click', function () {
    window.location.reload()
  })
  el.appendChild(message)
  el.appendChild(button)
}, 10000)
