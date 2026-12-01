// Adapta un express.Router para usarlo igual en server.js (app.use(prefix, ...))
// y como función serverless de Vercel, que entrega la URL completa con el prefijo.
export function routerHandler(router, prefix) {
  return function handler(req, res, next) {
    if (req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`)) {
      req.url = req.url.slice(prefix.length) || '/'
    }

    return new Promise((resolve) => {
      router(req, res, (err) => {
        if (next) {
          next(err)
        } else if (err) {
          console.error(`[${prefix}] Error:`, err)
          res.status(500).json({ success: false, error: err.message })
        } else {
          res.status(404).json({ success: false, error: `Ruta no encontrada: ${req.method} ${prefix}${req.url}` })
        }
        resolve()
      })
      res.on('finish', resolve)
    })
  }
}
