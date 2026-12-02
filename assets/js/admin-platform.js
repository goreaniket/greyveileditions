import { supabase } from './supabase-client.js'

const ADMIN_ROLES = new Set(['admin', 'super_admin'])
const ROLE_OPTIONS = ['reader', 'admin', 'super_admin']
const ANNOUNCEMENT_IMAGE_BUCKET = 'announcement-images'
const MAX_ANNOUNCEMENT_IMAGE_BYTES = 5 * 1024 * 1024
const getText = (value, fallback = '') => String(value ?? '').trim() || fallback
const bySelector = (selector) => document.querySelector(selector)
const clear = (node) => { if (node) node.replaceChildren() }
const formatDate = (value) => {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '-' : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(date)
}
const formatRole = (role) => role === 'super_admin' ? 'Super Admin' : role === 'admin' ? 'Admin' : 'Customer'
const create = (tag, className = '', text = '') => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
const setStatus = (selector, message, type = '') => {
  const node = bySelector(selector)
  if (!node) return
  node.textContent = message
  node.dataset.status = type
}
const nullableNumber = (value) => getText(value) ? Number(value) : null
const nullableDate = (value) => getText(value) ? new Date(value).toISOString() : null

const sessionToken = async () => {
  const { data } = await supabase.auth.getSession()
  return data?.session?.access_token || ''
}

const adminApiGet = async (path) => {
  const token = await sessionToken()
  const response = await fetch(path, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload?.error?.message || 'Admin data could not be loaded.')
    error.code = payload?.error?.code || `HTTP ${response.status}`
    throw error
  }
  return payload
}

const state = {
  user: null,
  profile: null,
  users: [],
  reviews: [],
  profiles: [],
  books: [],
  coupons: [],
  couponProducts: [],
  couponUsages: [],
  announcements: [],
}

const isSuperAdmin = () => state.profile?.role === 'super_admin'

const accessSummary = (summary) => {
  if (!summary) return 'Access details unavailable'
  const parts = [
    summary.collections ? `${summary.collections} collection` : '',
    summary.series ? `${summary.series} series` : '',
    summary.books ? `${summary.books} book` : '',
    summary.direct_grants ? `${summary.direct_grants} grant` : '',
  ].filter(Boolean)
  if (summary.incomplete) return [...parts, 'Some access details unavailable'].join(', ')
  return parts.join(', ') || 'No paid access'
}

const renderUsers = () => {
  const table = bySelector('[data-users-table]')
  if (!table) return
  clear(table)
  const query = getText(bySelector('[data-user-search]')?.value).toLowerCase()
  const roleFilter = getText(bySelector('[data-user-role]')?.value)
  const headings = Array.from(table.closest('table').querySelectorAll('thead th'))
  const users = state.users.filter((profile) => {
    const haystack = `${profile.display_name || ''} ${profile.email || ''}`.toLowerCase()
    return (!query || haystack.includes(query)) && (!roleFilter || (profile.role === 'customer' ? 'reader' : profile.role) === roleFilter)
  })

  users.forEach((profile) => {
    const row = document.createElement('tr')
    ;[
      getText(profile.display_name, 'Unnamed reader'),
      getText(profile.email, 'Email unavailable'),
      formatRole(profile.role),
      formatDate(profile.created_at),
      accessSummary(profile.summary),
    ].forEach((value) => {
      const cell = document.createElement('td')
      cell.textContent = value
      row.append(cell)
    })

    const controlCell = document.createElement('td')
    if (isSuperAdmin() && profile.id !== state.user.id && profile.role !== 'super_admin') {
      const select = document.createElement('select')
      select.className = 'admin-compact-control'
      const savedRole = () => profile.role === 'admin' ? 'admin' : 'reader'
      for (const role of ['reader', 'admin']) {
        select.add(new Option(formatRole(role), role, false, role === savedRole()))
      }
      select.setAttribute('aria-label', `Role for ${getText(profile.display_name, profile.email)}`)
      const save = document.createElement('button')
      save.type = 'button'
      save.className = 'admin-action'
      save.textContent = 'Save role'
      save.disabled = true
      const status = document.createElement('span')
      status.className = 'admin-form-status'
      status.setAttribute('role', 'status')
      select.addEventListener('change', () => {
        status.textContent = ''
        save.disabled = select.value === savedRole()
        row.toggleAttribute('data-role-editing', !save.disabled)
      })
      save.addEventListener('click', async () => {
        const requestedRole = select.value
        if (requestedRole === savedRole()) return
        select.disabled = true
        save.disabled = true
        status.textContent = 'Saving…'
        try {
          const { data, error } = await supabase.rpc('greyveil_set_account_role', {
            target_user_id: profile.id,
            target_role: requestedRole,
          })
          if (error) throw error
          if (data !== requestedRole) throw new Error('The database did not confirm the role.')
          profile.role = data
          row.cells[2].textContent = formatRole(data)
          status.textContent = 'Saved'
          window.dispatchEvent(new CustomEvent('greyveil:role-changed', { detail: { userId: profile.id } }))
        } catch (error) {
          status.textContent = error.message || 'Role could not be saved.'
        } finally {
          select.disabled = false
          save.disabled = select.value === savedRole()
          row.toggleAttribute('data-role-editing', !save.disabled)
        }
      })
      controlCell.append(select, save, status)
    } else {
      controlCell.textContent = profile.id === state.user.id ? 'Current account' : profile.role === 'super_admin' ? 'Super Admin account' : 'Super Admin only'
    }
    row.append(controlCell)
    Array.from(row.cells).forEach((cell, index) => { cell.dataset.label = headings[index]?.textContent.trim() || '' })
    table.append(row)
  })
  const empty = bySelector('[data-users-empty]')
  if (empty) empty.hidden = Boolean(users.length)
}

let usersRequest
const loadUsers = (manual = false) => {
  if (bySelector('[data-users-table] [data-role-editing]')) {
    if (manual) setStatus('[data-users-status]', 'Save or revert your pending role change, then refresh.', 'info')
    return usersRequest
  }
  if (manual) setStatus('[data-users-status]', 'Refreshing registered profiles…')
  if (usersRequest) return usersRequest
  const button = bySelector('[data-users-refresh]')
  if (button) button.disabled = true
  usersRequest = refreshUsers(manual).catch(() => {
    setStatus('[data-users-status]', 'Refresh failed. Select Refresh users to retry.', 'error')
  }).finally(() => {
    if (button) button.disabled = false
    usersRequest = null
  })
  return usersRequest
}

const refreshUsers = async (manual) => {
  let users
  let message = ''
  if (!state.users.length) setStatus('[data-users-status]', 'Loading registered profiles…')
  try {
    const payload = await adminApiGet('/api/admin-users')
    if (!Array.isArray(payload.users)) throw new Error('Invalid user list.')
    users = payload.users
    if (users.some((user) => !user.email)) message = 'Some email addresses could not be retrieved from the admin directory.'
  } catch (error) {
    const [result, orders, grants] = await Promise.all([
      supabase.from('profiles').select('id, display_name, role, created_at').order('created_at', { ascending: false }),
      supabase.from('orders').select('user_id, purchase_type').eq('status', 'paid'),
      supabase.from('book_access').select('user_id, expires_at').eq('is_visible', true).eq('can_read', true),
    ])
    if (result.error) {
      setStatus('[data-users-status]', state.users.length ? 'Refresh failed. Showing the last loaded profiles.' : 'Profiles could not load. Select Refresh users to retry.', 'error')
      return
    }
    const previous = new Map(state.users.map((user) => [user.id, user]))
    const now = Date.now()
    users = (result.data || []).map((profile) => {
      const cached = previous.get(profile.id)
      const paid = (orders.data || []).filter((order) => order.user_id === profile.id)
      const activeGrants = (grants.data || []).filter((grant) => grant.user_id === profile.id && (!grant.expires_at || Date.parse(grant.expires_at) > now))
      return {
        ...cached,
        ...profile,
        email: cached?.email || (profile.id === state.user.id ? state.user.email : ''),
        summary: orders.error && grants.error ? cached?.summary : {
          books: paid.filter((order) => order.purchase_type === 'book').length,
          series: paid.filter((order) => order.purchase_type === 'series').length,
          collections: paid.filter((order) => order.purchase_type === 'collection').length,
          direct_grants: activeGrants.length,
          incomplete: Boolean(orders.error || grants.error),
        },
      }
    })
    message = `Email directory unavailable (${error.code || 'network error'}). Showing data available to this admin session.`
  }
  if (bySelector('[data-users-table] [data-role-editing]')) return
  const changed = JSON.stringify(users) !== JSON.stringify(state.users)
  state.users = users
  if (changed || !users.length) renderUsers()
  setStatus('[data-users-status]', message || (manual ? `Refreshed. ${users.length} registered profiles.` : ''), message ? 'info' : '')
}

const reviewCard = (review) => {
  const profile = state.profiles.find((item) => String(item.id) === String(review.user_id))
  const book = state.books.find((item) => String(item.id) === String(review.book_id))
  const card = create('article', 'admin-platform-item admin-review-item')
  const heading = create('div', 'admin-platform-item__heading')
  const title = create('div')
  title.append(
    create('strong', '', getText(book?.title, 'Unknown book')),
    create('span', '', `${getText(profile?.display_name, 'Reader')} - ${review.rating}/5`)
  )
  heading.append(title, create('span', `admin-status admin-status--${review.moderation_status}`, review.moderation_status))
  const text = create('p', 'admin-review-item__text', review.review_text)
  const meta = create('p', 'admin-platform-item__meta', `Submitted ${formatDate(review.created_at)} - Updated ${formatDate(review.updated_at)}`)
  const actions = create('div', 'admin-form-actions')
  ;['pending', 'approved', 'rejected'].forEach((status) => {
    const button = create('button', `admin-action ${status === 'approved' ? 'admin-action--primary' : ''}`, status === 'pending' ? 'Return to Pending' : status === 'approved' ? 'Approve' : 'Reject')
    button.type = 'button'
    button.disabled = review.moderation_status === status
    button.addEventListener('click', async () => {
      button.disabled = true
      const { error } = await supabase.from('book_reviews').update({ moderation_status: status }).eq('id', review.id)
      if (error) window.alert(error.message || 'Review could not be updated.')
      else {
        review.moderation_status = status
        renderReviews()
      }
      button.disabled = false
    })
    actions.append(button)
  })
  card.append(heading, text, meta, actions)
  return card
}

const renderReviews = () => {
  const list = bySelector('[data-admin-reviews]')
  if (!list) return
  clear(list)
  const filter = getText(bySelector('[data-review-filter]')?.value)
  const reviews = state.reviews.filter((review) => !filter || review.moderation_status === filter)
  reviews.forEach((review) => list.append(reviewCard(review)))
  const empty = bySelector('[data-admin-reviews-empty]')
  if (empty) empty.hidden = Boolean(reviews.length)
}

const loadReviews = async () => {
  const [reviews, profiles, books] = await Promise.all([
    supabase.from('book_reviews').select('*').order('created_at', { ascending: false }),
    supabase.from('profiles').select('id, display_name'),
    supabase.from('books').select('id, title'),
  ])
  if (reviews.error) throw reviews.error
  state.reviews = reviews.data || []
  state.profiles = profiles.data || []
  state.books = books.data || []
  renderReviews()
}

const couponProductsFor = (couponId) => state.couponProducts.filter((item) => item.coupon_id === couponId)

const fillCouponForm = (coupon) => {
  const form = bySelector('[data-coupon-form]')
  if (!form) return
  form.reset()
  ;['id', 'code', 'description', 'discount_type', 'discount_value', 'fixed_final_price', 'maximum_total_uses', 'maximum_uses_per_user'].forEach((name) => {
    if (form.elements[name]) form.elements[name].value = coupon?.[name] ?? ''
  })
  form.elements.active.value = String(coupon?.active !== false)
  form.elements.valid_from.value = coupon?.valid_from ? coupon.valid_from.slice(0, 16) : ''
  form.elements.valid_until.value = coupon?.valid_until ? coupon.valid_until.slice(0, 16) : ''
  Array.from(form.elements.purchase_types || []).forEach((input) => {
    input.checked = (coupon?.applicable_purchase_types || ['book', 'series', 'collection']).includes(input.value)
  })
  form.elements.products.value = coupon
    ? couponProductsFor(coupon.id).map((item) => `${item.purchase_type}:${item.target_id}`).join('\n')
    : ''
  form.elements.code.focus()
}

const renderCoupons = () => {
  const list = bySelector('[data-admin-coupons]')
  if (!list) return
  clear(list)
  const wrap = create('div', 'admin-table-wrap')
  const table = create('table', 'admin-table admin-platform-table')
  table.innerHTML = '<thead><tr><th>Code</th><th>Description</th><th>Status</th><th>Discount</th><th>Valid From</th><th>Valid Until</th><th>Uses</th><th>Per User</th><th>Products</th><th>Actions</th></tr></thead>'
  const body = document.createElement('tbody')
  state.coupons.forEach((coupon) => {
    const row = document.createElement('tr')
    const redeemed = state.couponUsages.filter((usage) => usage.coupon_id === coupon.id && usage.status === 'redeemed').length
    const targets = couponProductsFor(coupon.id)
    const productSummary = targets.length
      ? targets.map((target) => `${target.purchase_type}:${target.target_id}`).join(', ')
      : `All ${(coupon.applicable_purchase_types || []).join(', ')}`
    const detail = coupon.discount_type === 'fixed_final_price'
      ? `Final ${(Number(coupon.fixed_final_price) / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}`
      : coupon.discount_type === 'fixed_amount'
        ? `${(Number(coupon.discount_value) / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' })} off`
        : `${coupon.discount_value}% off`
    const labels = ['Code', 'Description', 'Status', 'Discount', 'Valid From', 'Valid Until', 'Uses', 'Per User', 'Products']
    ;[
      coupon.code,
      getText(coupon.description, '-'),
      coupon.active ? 'Active' : 'Inactive',
      detail,
      formatDate(coupon.valid_from),
      formatDate(coupon.valid_until),
      `${redeemed} / ${coupon.maximum_total_uses || 'Unlimited'}`,
      coupon.maximum_uses_per_user || 'Unlimited',
      productSummary,
    ].forEach((value, index) => {
      const cell = create('td', '', String(value))
      cell.dataset.label = labels[index]
      row.append(cell)
    })
    const actions = create('td', 'admin-platform-table__actions')
    actions.dataset.label = 'Actions'
    const edit = create('button', 'admin-action', 'Edit')
    edit.type = 'button'
    edit.addEventListener('click', () => fillCouponForm(coupon))
    const toggle = create('button', 'admin-action', coupon.active ? 'Deactivate' : 'Activate')
    toggle.type = 'button'
    toggle.addEventListener('click', async () => {
      const { error } = await supabase.from('coupons').update({ active: !coupon.active, updated_at: new Date().toISOString() }).eq('id', coupon.id)
      if (error) window.alert(error.message)
      else { coupon.active = !coupon.active; renderCoupons() }
    })
    const remove = create('button', 'admin-action admin-action--danger', 'Delete')
    remove.type = 'button'
    remove.addEventListener('click', async () => {
      if (!window.confirm(`Delete coupon ${coupon.code}?`)) return
      const { error } = await supabase.from('coupons').delete().eq('id', coupon.id)
      if (error) window.alert(error.message)
      else { state.coupons = state.coupons.filter((item) => item.id !== coupon.id); renderCoupons() }
    })
    actions.append(edit, toggle, remove)
    row.append(actions)
    body.append(row)
  })
  table.append(body)
  wrap.append(table)
  list.append(wrap)
  if (!state.coupons.length) list.append(create('p', 'admin-empty', 'No coupons have been created.'))
}

const loadCoupons = async () => {
  if (!isSuperAdmin()) return
  const [coupons, products, usages] = await Promise.all([
    supabase.from('coupons').select('*').order('created_at', { ascending: false }),
    supabase.from('coupon_products').select('*'),
    supabase.from('coupon_usages').select('coupon_id, status'),
  ])
  if (coupons.error) throw coupons.error
  if (products.error) throw products.error
  if (usages.error) throw usages.error
  state.coupons = coupons.data || []
  state.couponProducts = products.data || []
  state.couponUsages = usages.data || []
  renderCoupons()
}

const saveCoupon = async (event) => {
  event.preventDefault()
  const form = event.currentTarget
  const id = getText(form.elements.id.value)
  const applicableTypes = Array.from(form.querySelectorAll('[name="purchase_types"]:checked')).map((input) => input.value)
  if (!applicableTypes.length) return setStatus('[data-coupon-status]', 'Choose at least one purchase type.', 'error')
  const productLines = getText(form.elements.products.value).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const products = productLines.map((line) => {
    const separator = line.indexOf(':')
    const purchaseType = separator > 0 ? line.slice(0, separator).trim() : ''
    const targetId = separator > 0 ? line.slice(separator + 1).trim() : ''
    return ['book', 'series', 'collection'].includes(purchaseType) && targetId
      ? { purchase_type: purchaseType, target_id: targetId }
      : null
  })
  if (products.some((product) => !product)) {
    return setStatus('[data-coupon-status]', 'Use one valid type:id product target per line.', 'error')
  }
  const payload = {
    code: getText(form.elements.code.value).toUpperCase(),
    description: getText(form.elements.description.value) || null,
    active: form.elements.active.value === 'true',
    discount_type: form.elements.discount_type.value,
    discount_value: Number(form.elements.discount_value.value || 0),
    fixed_final_price: nullableNumber(form.elements.fixed_final_price.value),
    valid_from: nullableDate(form.elements.valid_from.value),
    valid_until: nullableDate(form.elements.valid_until.value),
    maximum_total_uses: nullableNumber(form.elements.maximum_total_uses.value),
    maximum_uses_per_user: nullableNumber(form.elements.maximum_uses_per_user.value),
    applicable_purchase_types: applicableTypes,
    applies_to_all_products: products.length === 0,
    updated_at: new Date().toISOString(),
    ...(!id ? { created_by: state.user.id } : {}),
  }
  setStatus('[data-coupon-status]', 'Saving coupon...', 'info')
  const result = id
    ? await supabase.from('coupons').update(payload).eq('id', id).select().single()
    : await supabase.from('coupons').insert(payload).select().single()
  if (result.error) return setStatus('[data-coupon-status]', result.error.message, 'error')

  const coupon = result.data
  await supabase.from('coupon_products').delete().eq('coupon_id', coupon.id)
  if (products.length) {
    const productResult = await supabase.from('coupon_products').insert(
      products.map((product) => ({ ...product, coupon_id: coupon.id }))
    )
    if (productResult.error) return setStatus('[data-coupon-status]', productResult.error.message, 'error')
  }
  form.reset()
  setStatus('[data-coupon-status]', 'Coupon saved.', 'success')
  await loadCoupons()
}

const fillAnnouncementForm = (announcement) => {
  const form = bySelector('[data-announcement-form]')
  if (!form) return
  form.dataset.filling = 'true'
  form.reset()
  delete form.dataset.filling
  ;['id', 'title', 'message', 'placement', 'audience', 'audience_target_id', 'image_url', 'cta_label', 'cta_url'].forEach((name) => {
    if (form.elements[name]) form.elements[name].value = announcement?.[name] ?? ''
  })
  form.elements.active.value = String(announcement?.active !== false)
  form.elements.starts_at.value = announcement?.starts_at ? announcement.starts_at.slice(0, 16) : ''
  form.elements.ends_at.value = announcement?.ends_at ? announcement.ends_at.slice(0, 16) : ''
  form.elements.image_file.value = ''
  form.dataset.originalImageUrl = announcement?.image_url || ''
  const preview = bySelector('[data-announcement-image-preview]')
  const remove = bySelector('[data-announcement-image-remove]')
  if (preview) {
    preview.src = announcement?.image_url || ''
    preview.hidden = !announcement?.image_url
  }
  if (remove) remove.hidden = !announcement?.image_url
  form.elements.title.focus()
}

const announcementStatus = (announcement) => {
  if (!announcement.active) return 'Inactive'
  const now = Date.now()
  const starts = announcement.starts_at ? Date.parse(announcement.starts_at) : null
  const ends = announcement.ends_at ? Date.parse(announcement.ends_at) : null
  if (Number.isFinite(starts) && starts > now) return 'Scheduled'
  if (Number.isFinite(ends) && ends <= now) return 'Expired'
  return 'Active'
}

const storagePathFromPublicUrl = (value) => {
  const marker = `/object/public/${ANNOUNCEMENT_IMAGE_BUCKET}/`
  const index = getText(value).indexOf(marker)
  return index >= 0 ? decodeURIComponent(getText(value).slice(index + marker.length)) : ''
}

const removeAnnouncementImage = async (imageUrl) => {
  const path = storagePathFromPublicUrl(imageUrl)
  if (path) await supabase.storage.from(ANNOUNCEMENT_IMAGE_BUCKET).remove([path])
}

const renderAnnouncements = () => {
  const list = bySelector('[data-admin-announcements]')
  if (!list) return
  clear(list)
  const wrap = create('div', 'admin-table-wrap')
  const table = create('table', 'admin-table admin-platform-table')
  table.innerHTML = '<thead><tr><th>Image</th><th>Title</th><th>Placement</th><th>Audience</th><th>Start</th><th>End</th><th>Status</th><th>CTA</th><th>Actions</th></tr></thead>'
  const body = document.createElement('tbody')
  state.announcements.forEach((announcement) => {
    const row = document.createElement('tr')
    const imageCell = document.createElement('td')
    imageCell.dataset.label = 'Image'
    if (announcement.image_url) {
      const image = create('img', 'admin-announcement-thumbnail')
      image.src = announcement.image_url
      image.alt = ''
      imageCell.append(image)
    } else imageCell.textContent = '-'
    row.append(imageCell)
    const labels = ['Title', 'Placement', 'Audience', 'Start', 'End', 'Status', 'CTA']
    ;[
      announcement.title,
      announcement.placement,
      announcement.audience,
      formatDate(announcement.starts_at),
      formatDate(announcement.ends_at),
      announcementStatus(announcement),
      announcement.cta_label
        ? `${announcement.cta_label}${announcement.cta_url ? ` - ${announcement.cta_url}` : ''}`
        : '-',
    ].forEach((value, index) => {
      const cell = create('td', '', value)
      cell.dataset.label = labels[index]
      row.append(cell)
    })
    const actions = create('td', 'admin-platform-table__actions')
    actions.dataset.label = 'Actions'
    const edit = create('button', 'admin-action', 'Edit')
    edit.type = 'button'
    edit.addEventListener('click', () => fillAnnouncementForm(announcement))
    const toggle = create('button', 'admin-action', announcement.active ? 'Deactivate' : 'Activate')
    toggle.type = 'button'
    toggle.addEventListener('click', async () => {
      const { error } = await supabase.from('announcements').update({ active: !announcement.active, updated_at: new Date().toISOString() }).eq('id', announcement.id)
      if (error) window.alert(error.message)
      else { announcement.active = !announcement.active; renderAnnouncements() }
    })
    const remove = create('button', 'admin-action admin-action--danger', 'Delete')
    remove.type = 'button'
    remove.addEventListener('click', async () => {
      if (!window.confirm(`Delete announcement ${announcement.title}?`)) return
      const { error } = await supabase.from('announcements').delete().eq('id', announcement.id)
      if (error) return window.alert(error.message)
      await removeAnnouncementImage(announcement.image_url)
      state.announcements = state.announcements.filter((item) => item.id !== announcement.id)
      renderAnnouncements()
    })
    actions.append(edit, toggle, remove)
    row.append(actions)
    body.append(row)
  })
  table.append(body)
  wrap.append(table)
  list.append(wrap)
  if (!state.announcements.length) list.append(create('p', 'admin-empty', 'No announcements have been created.'))
}

const loadAnnouncements = async () => {
  const { data, error } = await supabase.from('announcements').select('*').order('created_at', { ascending: false })
  if (error) throw error
  state.announcements = data || []
  renderAnnouncements()
}

const saveAnnouncement = async (event) => {
  event.preventDefault()
  const form = event.currentTarget
  const id = getText(form.elements.id.value)
  const audience = form.elements.audience.value
  const imageFile = form.elements.image_file.files?.[0] || null
  const originalImageUrl = getText(form.dataset.originalImageUrl)
  const selectedImageUrl = getText(form.elements.image_url.value)
  let uploadedImageUrl = selectedImageUrl || null
  let uploadedStoragePath = ''
  if (imageFile) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(imageFile.type) || imageFile.size > MAX_ANNOUNCEMENT_IMAGE_BYTES) {
      return setStatus('[data-announcement-image-status]', 'Choose a PNG, JPEG, or WebP image no larger than 5 MB.', 'error')
    }
    const extension = imageFile.type === 'image/png' ? 'png' : imageFile.type === 'image/webp' ? 'webp' : 'jpg'
    uploadedStoragePath = `${state.user.id}/${crypto.randomUUID()}.${extension}`
    setStatus('[data-announcement-image-status]', 'Uploading image...', 'info')
    const upload = await supabase.storage.from(ANNOUNCEMENT_IMAGE_BUCKET).upload(uploadedStoragePath, imageFile, {
      contentType: imageFile.type,
      upsert: false,
    })
    if (upload.error) return setStatus('[data-announcement-image-status]', 'Image upload failed. Please try again.', 'error')
    uploadedImageUrl = supabase.storage.from(ANNOUNCEMENT_IMAGE_BUCKET).getPublicUrl(uploadedStoragePath).data.publicUrl
  }
  const payload = {
    title: getText(form.elements.title.value),
    message: getText(form.elements.message.value),
    placement: form.elements.placement.value,
    audience,
    audience_target_id: ['series-owner', 'collection-owner'].includes(audience) ? getText(form.elements.audience_target_id.value) : null,
    image_url: uploadedImageUrl,
    cta_label: getText(form.elements.cta_label.value) || null,
    cta_url: getText(form.elements.cta_url.value) || null,
    starts_at: nullableDate(form.elements.starts_at.value),
    ends_at: nullableDate(form.elements.ends_at.value),
    active: form.elements.active.value === 'true',
    updated_at: new Date().toISOString(),
    ...(!id ? { created_by: state.user.id } : {}),
  }
  setStatus('[data-announcement-status]', 'Saving announcement...', 'info')
  const result = id
    ? await supabase.from('announcements').update(payload).eq('id', id)
    : await supabase.from('announcements').insert(payload)
  if (result.error) {
    if (uploadedStoragePath) await supabase.storage.from(ANNOUNCEMENT_IMAGE_BUCKET).remove([uploadedStoragePath])
    return setStatus('[data-announcement-status]', result.error.message, 'error')
  }
  if (originalImageUrl && originalImageUrl !== uploadedImageUrl) await removeAnnouncementImage(originalImageUrl)
  form.reset()
  form.dataset.originalImageUrl = ''
  const preview = bySelector('[data-announcement-image-preview]')
  if (preview) { preview.src = ''; preview.hidden = true }
  bySelector('[data-announcement-image-remove]')?.setAttribute('hidden', '')
  setStatus('[data-announcement-image-status]', '', '')
  setStatus('[data-announcement-status]', 'Announcement saved.', 'success')
  await loadAnnouncements()
}

const init = async () => {
  const { data: userResult } = await supabase.auth.getUser()
  state.user = userResult?.user || null
  if (!state.user) return
  const { data: profile } = await supabase.from('profiles').select('id, role').eq('id', state.user.id).maybeSingle()
  state.profile = profile
  if (!ADMIN_ROLES.has(profile?.role)) return

  document.body.dataset.platformUsersManaged = 'true'
  document.querySelectorAll('[data-super-admin-only]').forEach((node) => {
    node.hidden = !isSuperAdmin()
  })
  const roleFilter = bySelector('[data-user-role]')
  if (roleFilter && roleFilter.options.length === 1) {
    ROLE_OPTIONS.forEach((role) => roleFilter.add(new Option(formatRole(role), role)))
  }

  bySelector('[data-user-search]')?.addEventListener('input', () => window.setTimeout(renderUsers, 0))
  roleFilter?.addEventListener('change', () => window.setTimeout(renderUsers, 0))
  bySelector('[data-review-filter]')?.addEventListener('change', renderReviews)
  bySelector('[data-coupon-form]')?.addEventListener('submit', saveCoupon)
  bySelector('[data-announcement-form]')?.addEventListener('submit', saveAnnouncement)
  bySelector('[data-announcement-form]')?.addEventListener('reset', (event) => {
    if (event.currentTarget.dataset.filling === 'true') return
    event.currentTarget.dataset.originalImageUrl = ''
    window.setTimeout(() => {
      const preview = bySelector('[data-announcement-image-preview]')
      if (preview) { preview.src = ''; preview.hidden = true }
      bySelector('[data-announcement-image-remove]')?.setAttribute('hidden', '')
      setStatus('[data-announcement-image-status]', '', '')
    }, 0)
  })
  const imageInput = bySelector('[data-announcement-form] [name="image_file"]')
  imageInput?.addEventListener('change', () => {
    const file = imageInput.files?.[0]
    const preview = bySelector('[data-announcement-image-preview]')
    const remove = bySelector('[data-announcement-image-remove]')
    if (!file || !preview) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > MAX_ANNOUNCEMENT_IMAGE_BYTES) {
      imageInput.value = ''
      return setStatus('[data-announcement-image-status]', 'Choose a PNG, JPEG, or WebP image no larger than 5 MB.', 'error')
    }
    preview.src = URL.createObjectURL(file)
    preview.hidden = false
    if (remove) remove.hidden = false
    setStatus('[data-announcement-image-status]', `${file.name} ready to upload.`, 'success')
  })
  bySelector('[data-announcement-image-remove]')?.addEventListener('click', () => {
    const form = bySelector('[data-announcement-form]')
    form.elements.image_file.value = ''
    form.elements.image_url.value = ''
    const preview = bySelector('[data-announcement-image-preview]')
    if (preview) { preview.src = ''; preview.hidden = true }
    bySelector('[data-announcement-image-remove]').hidden = true
    setStatus('[data-announcement-image-status]', 'Image removed from this announcement.', 'info')
  })
  bySelector('[data-admin-refresh]')?.addEventListener('click', () => window.setTimeout(loadAll, 0))

  bySelector('[data-users-refresh]')?.addEventListener('click', () => loadUsers(true))
  const refreshVisibleUsers = () => {
    if (!document.hidden && bySelector('[data-admin-panel="users"].is-active')) loadUsers()
  }
  document.addEventListener('visibilitychange', refreshVisibleUsers)
  bySelector('[data-admin-tab="users"]')?.addEventListener('click', () => window.setTimeout(refreshVisibleUsers, 0))
  window.setInterval(refreshVisibleUsers, 20000)
  await loadAll()
}

const loadAll = async () => {
  const tasks = [loadUsers(), loadReviews(), loadAnnouncements()]
  if (isSuperAdmin()) tasks.push(loadCoupons())
  const results = await Promise.allSettled(tasks)
  results.filter((result) => result.status === 'rejected').forEach((result) => {
    console.info('Admin platform section could not be loaded.', { message: result.reason?.message })
  })
}

init()
