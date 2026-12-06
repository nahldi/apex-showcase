                                                                              
                                                                          
const $ = (id) => document.getElementById(id)

$('sync').addEventListener('click', async () => {
  const originText = $('origin').value.trim()
  const status = $('status')
  if (!originText) { status.textContent = 'Enter the site to sync.'; status.className = 'err'; return }
  $('sync').disabled = true
  status.textContent = 'Requesting access to this site...'; status.className = ''
  try {
    const url = new URL(originText.includes('://') ? originText : `https://${originText}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('unsupported origin')
    url.username = ''; url.password = ''; url.search = ''; url.hash = ''; url.pathname = '/'
    const permissionOrigin = `${url.protocol}//${url.hostname}/*`
    const granted = await chrome.permissions.request({ origins: [permissionOrigin] })
    if (!granted) throw new Error('site access was not granted')

    status.textContent = `Reading cookies for ${url.hostname}...`
    const cookies = await chrome.cookies.getAll({ url: url.href })
    const jar = cookies.map((c) => ({
      name: c.name, value: c.value, domain: c.domain, path: c.path,
      secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
      expirationDate: c.expirationDate, hostOnly: c.hostOnly, session: c.session
    }))
    status.textContent = `Sending ${jar.length} cookies to Apex...`
    const out = await chrome.runtime.sendNativeMessage('io.github.nahldi.apex.cookie_import', {
      origin: url.origin,
      cookies: jar
    })
    if (out?.ok) {
      status.textContent = `Sent ${jar.length} cookies for ${url.hostname}. Switch to Apex to finish the import.`
      status.className = 'ok'
    } else {
      status.textContent = out?.error || 'Apex rejected the sync. Open /import-cookies in Apex, then retry.'
      status.className = 'err'
    }
  } catch (error) {
    status.textContent = error instanceof Error && error.message
      ? error.message
      : 'Could not reach the registered Apex host. Open Apex, run /import-cookies, then retry.'
    status.className = 'err'
  } finally {
    $('sync').disabled = false
  }
})
