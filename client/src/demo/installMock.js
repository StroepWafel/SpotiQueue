export function installDemoMock(axiosInstance) {
  if (import.meta.env.VITE_DEMO_MODE !== 'true') return
  const handlers = import('./handlers.js').then((mod) => {
    mod.setDemoBase(import.meta.env.BASE_URL)
    return mod
  })
  axiosInstance.defaults.adapter = async (config) => {
    const { handleDemoRequest } = await handlers
    const result = handleDemoRequest(config)
    const response = {
      data: result.data,
      status: result.status,
      statusText: result.status < 400 ? 'OK' : 'Error',
      headers: { 'content-type': 'application/json' },
      config,
      request: {}
    }
    if (result.status >= 400) {
      const error = new Error(`Request failed with status code ${result.status}`)
      error.response = response
      error.config = config
      throw error
    }
    return response
  }
}
