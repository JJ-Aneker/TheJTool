// Admin routes - User management with Supabase Admin API
import express from 'express'
import { routerHandler } from './_lib/routerHandler.js'
import { createClient } from '@supabase/supabase-js'

const router = express.Router()

// Helper to get Supabase Admin client (bypasses RLS)
const getSupabaseAdmin = () => {
  return createClient(
    process.env.VITE_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    }
  )
}

/**
 * POST /api/admin/activate-user
 * Manually confirm user's email (activate account in Supabase Auth)
 */
router.post('/activate-user', async (req, res) => {
  try {
    const { userId } = req.body

    if (!userId) {
      return res.status(400).json({ success: false, error: 'userId is required' })
    }

    const supabaseAdmin = getSupabaseAdmin()

    // Update user's email_confirmed_at using Admin API
    const { data, error } = await supabaseAdmin.auth.admin.updateUserById(
      userId,
      {
        email_confirm: true
      }
    )

    if (error) {
      console.error('Error activating user:', error)
      return res.status(500).json({ success: false, error: error.message })
    }

    res.json({ success: true, message: 'Usuario activado exitosamente', user: data.user })
  } catch (error) {
    console.error('Activate user error:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

/**
 * POST /api/admin/approve-user
 * Approve user in profiles table (set approved=true)
 */
router.post('/approve-user', async (req, res) => {
  try {
    const { userId } = req.body

    if (!userId) {
      return res.status(400).json({ success: false, error: 'userId is required' })
    }

    const supabaseAdmin = getSupabaseAdmin()

    // Update profile approved status
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update({ approved: true })
      .eq('user_id', userId)
      .select()

    if (error) {
      console.error('Error approving user:', error)
      return res.status(500).json({ success: false, error: error.message })
    }

    res.json({ success: true, message: 'Usuario aprobado exitosamente', profile: data[0] })
  } catch (error) {
    console.error('Approve user error:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

/**
 * POST /api/admin/activate-and-approve-user
 * Both activate email AND approve user (most common action)
 */
router.post('/activate-and-approve-user', async (req, res) => {
  try {
    const { userId } = req.body

    if (!userId) {
      return res.status(400).json({ success: false, error: 'userId is required' })
    }

    const supabaseAdmin = getSupabaseAdmin()

    // 1. Activate email in Auth
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.updateUserById(
      userId,
      {
        email_confirm: true
      }
    )

    if (authError) {
      console.error('Error activating user:', authError)
      return res.status(500).json({ success: false, error: authError.message })
    }

    // 2. Approve in profiles
    const { data: profileData, error: profileError } = await supabaseAdmin
      .from('profiles')
      .update({ approved: true })
      .eq('user_id', userId)
      .select()

    if (profileError) {
      console.error('Error approving user:', profileError)
      return res.status(500).json({ success: false, error: profileError.message })
    }

    res.json({
      success: true,
      message: 'Usuario activado y aprobado exitosamente',
      user: authData.user,
      profile: profileData[0]
    })
  } catch (error) {
    console.error('Activate and approve user error:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

/**
 * GET /api/admin/user-status/:userId
 * Get complete user status (auth + profile)
 */
router.get('/user-status/:userId', async (req, res) => {
  try {
    const { userId } = req.params

    const supabaseAdmin = getSupabaseAdmin()

    // Get auth user
    const { data: authUser, error: authError } = await supabaseAdmin.auth.admin.getUserById(userId)

    if (authError) {
      return res.status(500).json({ success: false, error: authError.message })
    }

    // Get profile
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .single()

    if (profileError) {
      return res.status(500).json({ success: false, error: profileError.message })
    }

    res.json({
      success: true,
      status: {
        email: authUser.user.email,
        emailConfirmed: !!authUser.user.email_confirmed_at,
        emailConfirmedAt: authUser.user.email_confirmed_at,
        approved: profile.approved,
        role: profile.role,
        createdAt: authUser.user.created_at
      }
    })
  } catch (error) {
    console.error('Get user status error:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

/**
 * POST /api/admin/storage/signed-upload-url
 * Returns a signed upload URL so the frontend can upload directly to Storage
 * without needing RLS INSERT policy
 */
router.post('/storage/signed-upload-url', async (req, res) => {
  try {
    const { userId, fileName } = req.body
    if (!userId || !fileName) {
      return res.status(400).json({ success: false, error: 'userId and fileName are required' })
    }

    const supabaseAdmin = getSupabaseAdmin()
    const timestamp = Date.now()
    const sanitized = fileName.replace(/[^a-zA-Z0-9.-]/g, '_')
    const filePath = `${userId}/${timestamp}-${sanitized}`

    const { data, error } = await supabaseAdmin.storage
      .from('document-uploads')
      .createSignedUploadUrl(filePath)

    if (error) {
      return res.status(500).json({ success: false, error: error.message })
    }

    const { data: { publicUrl } } = supabaseAdmin.storage
      .from('document-uploads')
      .getPublicUrl(filePath)

    res.json({ success: true, signedUrl: data.signedUrl, token: data.token, path: filePath, publicUrl })
  } catch (error) {
    console.error('[Admin] signed-upload-url error:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

/**
 * GET /api/admin/storage/covers
 * List ALL saved cover images (public to all users) — uses service key to bypass RLS
 */
router.get('/storage/covers', async (req, res) => {
  try {
    console.log('[Admin] SUPABASE_URL:', process.env.VITE_SUPABASE_URL)
    console.log('[Admin] SERVICE_KEY defined:', !!process.env.SUPABASE_SERVICE_KEY)

    const supabaseAdmin = getSupabaseAdmin()

    // List all folders (user directories) in the bucket
    const { data: folders, error: foldersError } = await supabaseAdmin.storage
      .from('document-uploads')
      .list('', { limit: 1000 })

    if (foldersError) {
      console.error('[Admin] Error listing folders:', foldersError)
      return res.status(500).json({ success: false, error: foldersError.message })
    }

    // For each folder, list PNG files
    const allCovers = []
    for (const folder of folders || []) {
      if (!folder.id) continue // Skip files, only process folders

      const { data: files, error: filesError } = await supabaseAdmin.storage
        .from('document-uploads')
        .list(folder.name, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } })

      if (filesError) {
        console.error(`[Admin] Error listing files in ${folder.name}:`, filesError)
        continue
      }

      const covers = (files || [])
        .filter(f => f.name.toLowerCase().endsWith('.png'))
        .map(f => {
          const path = `${folder.name}/${f.name}`
          const { data: { publicUrl } } = supabaseAdmin.storage
            .from('document-uploads')
            .getPublicUrl(path)
          return {
            name: f.name,
            path,
            url: publicUrl,
            created_at: f.created_at,
            size: f.metadata?.size || 0,
            owner: folder.name // user ID que subió la portada
          }
        })

      allCovers.push(...covers)
    }

    // Sort all covers by created_at desc
    allCovers.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))

    res.json({ success: true, covers: allCovers })
  } catch (error) {
    console.error('[Admin] List all covers error:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

/**
 * GET /api/admin/storage/covers/:userId
 * List user's saved cover images — uses service key to bypass RLS on storage.list()
 */
router.get('/storage/covers/:userId', async (req, res) => {
  try {
    const { userId } = req.params
    if (!userId) {
      return res.status(400).json({ success: false, error: 'userId is required' })
    }

    const supabaseAdmin = getSupabaseAdmin()

    const { data, error } = await supabaseAdmin.storage
      .from('document-uploads')
      .list(userId, { limit: 100, offset: 0, sortBy: { column: 'created_at', order: 'desc' } })

    if (error) {
      console.error('[Admin] Error listing covers:', error)
      return res.status(500).json({ success: false, error: error.message })
    }

    const covers = (data || [])
      .filter(f => f.name.toLowerCase().endsWith('.png'))
      .map(f => {
        const path = `${userId}/${f.name}`
        const { data: { publicUrl } } = supabaseAdmin.storage
          .from('document-uploads')
          .getPublicUrl(path)
        return {
          name: f.name,
          path,
          url: publicUrl,
          created_at: f.created_at,
          size: f.metadata?.size || 0
        }
      })

    res.json({ success: true, covers })
  } catch (error) {
    console.error('[Admin] List covers error:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

export default routerHandler(router, '/api/admin')
