const toggleButton = document.getElementById('toggle-live')
const captureButton = document.getElementById('capture-screen')
const api = window.dshLiveBubble

if (toggleButton && api) {
  toggleButton.addEventListener('click', () => {
    void api.toggle().catch(() => {
      // Main-process teardown may reject late bubble actions.
    })
  })
}

if (captureButton && api) {
  captureButton.addEventListener('click', () => {
    captureButton.disabled = true
    void api.captureScreen()
      .catch(() => {
        // Ignore late errors during shutdown.
      })
      .finally(() => {
        captureButton.disabled = false
      })
  })
}
