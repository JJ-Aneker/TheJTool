// Conexión a una instancia de Therefore™ guardada en "Instancias".
//
// El token se pide desde el navegador porque es el navegador quien lo usa:
// Therefore™ liga el token a la IP que lo solicitó, y un token obtenido por el
// servidor (otra IP) devuelve InvalidLogin en las consultas siguientes.
import { supabase } from '../config/supabaseClient'
import { thereforeService, describeError } from './thereforeService'

const loadCredentials = async (tenantId) => {
  const { data, error } = await supabase
    .from('tenants')
    .select('url, tenant, usuario, password, is_on_premise')
    .eq('id', tenantId)
    .single()
  if (error || !data) throw new Error('Instancia no encontrada')
  return data
}

const connectWith = async (cred) => {
  const { headers, baseUrl } = await thereforeService.connect(
    cred.url, cred.usuario, cred.password, cred.is_on_premise ? true : (cred.tenant || '')
  )
  return { headers, baseUrl }
}

export async function connectTenant(tenantId) {
  return connectWith(await loadCredentials(tenantId))
}

// Prueba de conexión para Instancias: mismo camino que Informes (token pedido y
// usado desde el navegador) más una consulta real para comprobar que el token vale.
// Con credentials prueba valores del formulario; una contraseña vacía usa la guardada.
// Devuelve { ok: true } o { ok: false, error }.
export async function testConnection({ tenantId, credentials } = {}) {
  try {
    let cred = credentials
    if (cred && !cred.password && tenantId) cred = { ...cred, password: (await loadCredentials(tenantId)).password }
    if (!cred) cred = await loadCredentials(tenantId)
    const conn = await connectWith(cred)
    await thApi(conn, 'GetCategoriesTree', {})
    return { ok: true }
  } catch (err) {
    const msg = String(err?.message || err)
    if (/InvalidLogin|Invalid user name or password|0xC000001B/i.test(msg)) {
      return { ok: false, error: 'Therefore™ rechaza el usuario o la contraseña. Si son correctos, el usuario puede estar bloqueado temporalmente por intentos fallidos.' }
    }
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
      return { ok: false, error: 'El navegador no puede llegar a la instancia. Revisa la URL; si es on-premise, conéctate a la red de la empresa o a la VPN.' }
    }
    return { ok: false, error: msg.replace(/^Error de conexión: /, '') }
  }
}

// Llamada genérica a la Web API. Lanza un error con .status para poder
// reintentar con un token nuevo cuando caduca (401).
export async function thApi(conn, operation, body = {}) {
  const resp = await fetch(`${conn.baseUrl}/${operation}`, {
    method: 'POST',
    headers: conn.headers,
    body: JSON.stringify(body)
  })
  if (!resp.ok) {
    const err = new Error(`${operation}: ${await describeError(resp)}`)
    err.status = resp.status
    throw err
  }
  return resp.json()
}

// El token ha caducado o ha sido sustituido por otro (Therefore™ responde InvalidLogin, a veces con HTTP 500)
export const isAuthError = (err) => {
  const msg = String(err?.message || err || '')
  return err?.status === 401 || /\b401\b|InvalidLogin|0xC000001B|Invalid user name or password/i.test(msg)
}

// Árbol de categorías → lista plana con la ruta de carpetas
export function flattenCategoryTree(tree) {
  const out = []
  const walk = (items, path) => {
    (items || []).forEach(node => {
      const children = node.ChildItems || node.SubCategories || node.Children || []
      const catNo = node.ItemNo ?? node.CategoryNo
      const isFolder = node.ItemType === 1 || (children.length && node.ItemType !== 2)
      if (isFolder) walk(children, [...path, node.Name])
      else if (catNo !== undefined) out.push({ catNo, name: node.Name || `Categoría ${catNo}`, path: path.join(' / ') })
    })
  }
  walk(tree, [])
  return out
}
