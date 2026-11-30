async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers }
  });
  const result = await response.json().catch(() => ({ ok: false, error: { message: 'Сервер вернул некорректный ответ' } }));
  if (!response.ok || !result.ok) {
    const error = new Error(result.error?.message || 'Не удалось выполнить запрос');
    error.code = result.error?.code;
    error.details = result.error?.details;
    throw error;
  }
  return result.data;
}

export const api = {
  summary: () => request('/api/summary'),
  updateTree: (data) => request('/api/tree', { method:'PATCH', body:JSON.stringify(data) }),
  previewImport: (data) => request('/api/import/preview', { method: 'POST', body: JSON.stringify(data) }),
  confirmImport: (data) => request('/api/import/confirm', { method: 'POST', body: JSON.stringify(data) }),
  me: () => request('/api/auth/me'),
  signup: (data) => request('/api/auth/signup', { method: 'POST', body: JSON.stringify(data) }),
  signin: (data) => request('/api/auth/signin', { method: 'POST', body: JSON.stringify(data) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  tree: () => request('/api/tree'),
  person: (id) => request(`/api/persons/${id}`),
  createPerson: (data) => request('/api/persons', { method: 'POST', body: JSON.stringify(data) }),
  updatePerson: (id, data) => request(`/api/persons/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deletePerson: (id) => request(`/api/persons/${id}`, { method: 'DELETE' }),
  createRelationship: (data) => request('/api/relationships', { method: 'POST', body: JSON.stringify(data) }),
  deleteRelationship: (id) => request(`/api/relationships/${id}`, { method: 'DELETE' }),
  createEvent: (personId, data) => request(`/api/persons/${personId}/events`, { method: 'POST', body: JSON.stringify(data) }),
  updateEvent: (id, data) => request(`/api/events/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteEvent: (id) => request(`/api/events/${id}`, { method: 'DELETE' }),
  uploadMedia: (personId, file, caption = '') => request(`/api/persons/${personId}/media`, {
    method: 'POST', body: file,
    headers: { 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name), 'x-media-caption': encodeURIComponent(caption) }
  }),
  deleteMedia: (id) => request(`/api/media/${id}`, { method: 'DELETE' })
};
