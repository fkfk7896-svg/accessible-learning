import { useState, useEffect, useCallback, useMemo } from 'react';
import { API_URL, buildAuthHeaders, fetchWithTimeout } from '../api';
import AuthPanel from './AuthPanel';

const MAX_TITLE_LENGTH = 255;
const MAX_CATEGORY_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 5000;

function MainContent({
  token,
  user,
  onAuthSuccess,
  onLogout,
  isLargeText,
  onToggleLargeText
}) {
  const userRole = typeof user?.role === 'string' ? user.role : '';
  const isAdmin = userRole === 'admin';

  const [items, setItems] = useState([]);
  const [resourceSearch, setResourceSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [serverStatus, setServerStatus] = useState('');
  const [dbStatus, setDbStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState(null);
  const [formSuccess, setFormSuccess] = useState(null);
  const [isAdding, setIsAdding] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editError, setEditError] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const [searchWord, setSearchWord] = useState('dyslexia');
  const [dictResult, setDictResult] = useState(null);
  const [dictLoading, setDictLoading] = useState(false);
  const [dictError, setDictError] = useState(null);
  const [speechNotice, setSpeechNotice] = useState(null);

  const [aiResults, setAiResults] = useState({});
  const [aiLoadingId, setAiLoadingId] = useState(null);
  const [aiErrors, setAiErrors] = useState({});

  useEffect(() => {
    setEditingId(null);
    setEditTitle('');
    setEditCategory('');
    setEditDescription('');
    setEditError(null);
    setActionError(null);
    setFormError(null);
    setFormSuccess(null);
    setConfirmDeleteId(null);
  }, [user, isAdmin]);

  const categoryOptions = useMemo(() => {
    const seen = new Map();
    items.forEach((item) => {
      const raw = typeof item.category === 'string' ? item.category.trim() : '';
      if (!raw) return;
      const key = raw.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, raw);
      }
    });
    return Array.from(seen.values());
  }, [items]);

  useEffect(() => {
    if (
      selectedCategory !== 'All' &&
      !categoryOptions.some(
        (cat) => cat.toLowerCase() === selectedCategory.toLowerCase()
      )
    ) {
      setSelectedCategory('All');
    }
  }, [categoryOptions, selectedCategory]);

  const filteredItems = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase();
    const selectedLower = selectedCategory.toLowerCase();

    return items.filter((item) => {
      const itemCategory = (item.category || '').toLowerCase();
      const matchesCategory =
        selectedCategory === 'All' || itemCategory === selectedLower;
      const matchesSearch =
        !q ||
        (item.title || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        itemCategory.includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [items, resourceSearch, selectedCategory]);

  const clearAiStateForItem = (id) => {
    setAiResults((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setAiErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const fetchBackendData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      // Load /status and /items independently so a /status error does not hide resources.
      const [statusResult, itemsResult] = await Promise.allSettled([
        fetchWithTimeout(`${API_URL}/status`, {}, 60000),
        fetchWithTimeout(`${API_URL}/items`, {}, 60000)
      ]);

      if (statusResult.status === 'fulfilled' && statusResult.value.ok) {
        try {
          const statusData = await statusResult.value.json();
          setServerStatus(statusData.status || 'ok');
          setDbStatus(statusData.database || '');
        } catch {
          setServerStatus('unavailable');
          setDbStatus('');
        }
      } else {
        setServerStatus('unavailable');
        setDbStatus('');
      }

      if (itemsResult.status === 'rejected') {
        throw itemsResult.reason instanceof Error
          ? itemsResult.reason
          : new Error('Failed to load learning resources from server.');
      }

      const itemsRes = itemsResult.value;
      if (!itemsRes.ok) {
        const errData = await itemsRes.json().catch(() => ({}));
        throw new Error(
          errData.error || `Failed to load learning resources (HTTP ${itemsRes.status}).`
        );
      }

      const itemsData = await itemsRes.json();
      setItems(Array.isArray(itemsData) ? itemsData : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBackendData();
  }, [fetchBackendData]);

  const formatApiError = (status, data, fallback) => {
    const detail = data?.error || fallback;
    if (status === 401) {
      return `Unauthorized (401): ${detail}`;
    }
    if (status === 403) {
      return `Forbidden (403): ${detail}`;
    }
    return `${detail} (HTTP ${status})`;
  };

  const handleAddItem = async (e) => {
    e.preventDefault();
    if (!isAdmin || isAdding) {
      return;
    }

    setFormError(null);
    setFormSuccess(null);
    setActionError(null);

    const trimmedTitle = title.trim();
    const trimmedCategory = category.trim();
    const trimmedDescription = description.trim();

    if (!trimmedTitle) {
      setFormError('Title is required. Please enter a title before submitting.');
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setFormError(`Title must be at most ${MAX_TITLE_LENGTH} characters.`);
      return;
    }
    if (trimmedCategory.length > MAX_CATEGORY_LENGTH) {
      setFormError(`Category must be at most ${MAX_CATEGORY_LENGTH} characters.`);
      return;
    }
    if (trimmedDescription.length > MAX_DESCRIPTION_LENGTH) {
      setFormError(`Description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`);
      return;
    }

    try {
      setIsAdding(true);
      const response = await fetchWithTimeout(
        `${API_URL}/items`,
        {
          method: 'POST',
          headers: buildAuthHeaders(token, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            title: trimmedTitle,
            category: trimmedCategory,
            description: trimmedDescription
          })
        },
        25000
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(formatApiError(response.status, data, 'Failed to add item'));
      }

      setItems((prev) => [...prev, data]);
      setTitle('');
      setCategory('');
      setDescription('');
      setFormSuccess(`Resource "${data.title}" saved to PostgreSQL.`);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setIsAdding(false);
    }
  };

  const startEditing = (item) => {
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditCategory(item.category);
    setEditDescription(item.description);
    setEditError(null);
    setActionError(null);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditError(null);
  };

  const handleUpdateItem = async (id) => {
    if (savingId === id) {
      return;
    }

    setEditError(null);
    setActionError(null);

    const trimmedTitle = editTitle.trim();
    const trimmedCategory = editCategory.trim();
    const trimmedDescription = editDescription.trim();

    if (!trimmedTitle) {
      setEditError('Title cannot be empty.');
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setEditError(`Title must be at most ${MAX_TITLE_LENGTH} characters.`);
      return;
    }
    if (!trimmedCategory) {
      setEditError('Category cannot be empty.');
      return;
    }
    if (trimmedCategory.length > MAX_CATEGORY_LENGTH) {
      setEditError(`Category must be at most ${MAX_CATEGORY_LENGTH} characters.`);
      return;
    }
    if (!trimmedDescription) {
      setEditError('Description cannot be empty.');
      return;
    }
    if (trimmedDescription.length > MAX_DESCRIPTION_LENGTH) {
      setEditError(`Description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`);
      return;
    }

    try {
      setSavingId(id);
      const response = await fetchWithTimeout(
        `${API_URL}/items/${id}`,
        {
          method: 'PATCH',
          headers: buildAuthHeaders(token, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            title: trimmedTitle,
            category: trimmedCategory,
            description: trimmedDescription
          })
        },
        25000
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(formatApiError(response.status, data, 'Failed to update item'));
      }

      setItems((prev) => prev.map((item) => (item.id === id ? data : item)));
      clearAiStateForItem(id);
      setEditingId(null);
      setEditError(null);
    } catch (err) {
      setEditError(err.message);
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteItem = async (id) => {
    if (deletingId === id) {
      return;
    }

    setActionError(null);

    try {
      setDeletingId(id);
      const response = await fetchWithTimeout(
        `${API_URL}/items/${id}`,
        {
          method: 'DELETE',
          headers: buildAuthHeaders(token)
        },
        25000
      );

      if (!response.ok && response.status !== 204) {
        const data = await response.json().catch(() => ({}));
        throw new Error(formatApiError(response.status, data, 'Failed to delete item'));
      }

      setItems((prev) => prev.filter((item) => item.id !== id));
      clearAiStateForItem(id);
      setConfirmDeleteId(null);
      if (editingId === id) {
        setEditingId(null);
        setEditError(null);
      }
    } catch (err) {
      setActionError(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDictionarySearch = async (e) => {
    e.preventDefault();
    setSpeechNotice(null);
    const cleanWord = searchWord.trim();
    if (!cleanWord) {
      setDictError('Please enter an English word.');
      return;
    }
    if (!/^[a-zA-Z-]+$/.test(cleanWord)) {
      setDictError('Please use English letters only (e.g. "apple" or "dyslexia").');
      return;
    }

    try {
      setDictLoading(true);
      setDictError(null);
      setDictResult(null);

      const response = await fetchWithTimeout(
        `${API_URL}/dictionary/${encodeURIComponent(cleanWord)}`,
        {},
        20000
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(formatApiError(response.status, data, 'Word not found'));
      }

      setDictResult(data);
    } catch (err) {
      setDictError(err.message);
    } finally {
      setDictLoading(false);
    }
  };

  const handleSpeakWord = (wordText) => {
    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      window.speechSynthesis &&
      typeof window.SpeechSynthesisUtterance === 'function'
    ) {
      setSpeechNotice(null);
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(wordText);
      utterance.lang = 'en-US';
      window.speechSynthesis.speak(utterance);
    } else {
      setSpeechNotice(
        'Browser text-to-speech is not available on this device. Please try another browser for spoken pronunciation.'
      );
    }
  };

  const handleSimplifyWithAI = async (item) => {
    try {
      setAiLoadingId(item.id);
      setAiErrors((prev) => ({ ...prev, [item.id]: null }));

      const response = await fetchWithTimeout(
        `${API_URL}/ai/simplify`,
        {
          method: 'POST',
          headers: buildAuthHeaders(token, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            title: item.title,
            description: item.description
          })
        },
        60000
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(formatApiError(response.status, data, 'AI simplification failed'));
      }

      setAiResults((prev) => ({ ...prev, [item.id]: data.simplifiedText }));
    } catch (err) {
      setAiErrors((prev) => ({ ...prev, [item.id]: err.message }));
    } finally {
      setAiLoadingId(null);
    }
  };

  return (
    <main>
      <section className="page-hero">
        <div className="hero-content">
          <div className="hero-top-row">
            <p className="section-label">LEARNING FOR EVERYONE</p>
            <button
              type="button"
              onClick={onToggleLargeText}
              aria-pressed={isLargeText}
              className="button button--secondary"
            >
              {isLargeText ? 'Normal Font Size' : 'Increase Font Size'}
            </button>
          </div>

          <h1>Accessible Learning</h1>
          <p>
            Learning becomes more manageable when information is clearly
            organized and presented in different ways. Small changes can help
            students understand and use educational materials more effectively.
          </p>
        </div>
      </section>

      <div className="workspace-top-grid">
        <AuthPanel user={user} onAuthSuccess={onAuthSuccess} onLogout={onLogout} />

        <section id="dictionary-section" className="content-section section-card">
          <h2>Word Helper (Dictionary API)</h2>
          <p className="section-subtitle">
            Look up difficult English words to see a clear definition and listen to pronunciation.
          </p>

          <form onSubmit={handleDictionarySearch} className="inline-search-form" noValidate>
            <div className="inline-field">
              <label htmlFor="dictionary-word-input" className="field-label">
                English word
              </label>
              <input
                id="dictionary-word-input"
                type="text"
                placeholder="Enter an English word (e.g. reading)"
                value={searchWord}
                onChange={(e) => setSearchWord(e.target.value)}
              />
            </div>
            <button type="submit" className="button" disabled={dictLoading}>
              {dictLoading ? 'Searching...' : 'Look Up'}
            </button>
          </form>

          {dictLoading && (
            <p className="muted-note" role="status">
              Loading word definition from Dictionary API...
            </p>
          )}

          {dictError && (
            <div className="alert-error" role="alert">
              {dictError}
            </div>
          )}

          {speechNotice && (
            <div className="alert-info" role="status">
              {speechNotice}
            </div>
          )}

          {dictResult && (
            <div className="dict-result-card">
              <h3>
                {dictResult.word}{' '}
                {dictResult.phonetic && (
                  <span className="phonetic-text">({dictResult.phonetic})</span>
                )}
              </h3>
              {dictResult.partOfSpeech && (
                <p>
                  <strong>Part of speech:</strong> {dictResult.partOfSpeech}
                </p>
              )}
              <p>
                <strong>Definition:</strong> {dictResult.definition}
              </p>
              {dictResult.example && (
                <p>
                  <strong>Example:</strong> &ldquo;{dictResult.example}&rdquo;
                </p>
              )}
              {dictResult.audioUrl ? (
                <audio controls src={dictResult.audioUrl} className="dict-audio">
                  Your browser does not support audio playback.
                </audio>
              ) : (
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => handleSpeakWord(dictResult.word)}
                  style={{ marginTop: '8px' }}
                >
                  Listen to Pronunciation
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      <section id="resources-section" className="content-section section-card">
        <h2>
          Learning Resources{' '}
          {serverStatus && (
            <span
              className={`status-pill ${
                serverStatus === 'unavailable' ? 'status-pill--warn' : ''
              }`}
            >
              Server: {serverStatus}
              {dbStatus ? ` | DB: ${dbStatus}` : ''}
            </span>
          )}
        </h2>

        {!user && (
          <div className="alert-info">
            Viewing as <strong>Guest</strong>. Log in as a <strong>Student</strong> or{' '}
            <strong>Admin</strong> to use AI Text Simplification. Admin credentials are required
            to create, edit, or delete resources.
          </div>
        )}

        {user && !isAdmin && (
          <div className="alert-info">
            Logged in as <strong>Student</strong>. You can run AI Text Simplification on any card.
            Modifying or deleting database resources is restricted to <strong>Admin</strong>{' '}
            accounts.
          </div>
        )}

        {actionError && (
          <div className="alert-error" role="alert">
            {actionError}
          </div>
        )}

        {loading && (
          <div className="alert-info" role="status">
            Loading resources from server... If the backend on Render is waking up from sleep, the
            first request can take 30–50 seconds.
          </div>
        )}

        {error && (
          <div className="alert-error" role="alert">
            <p style={{ margin: '0 0 8px 0' }}>{error}</p>
            <button
              type="button"
              className="button button--secondary"
              style={{ marginTop: 0 }}
              onClick={fetchBackendData}
            >
              Retry Connection
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            <div className="resources-toolbar">
              <div className="toolbar-field">
                <label htmlFor="resource-search-input" className="field-label">
                  Search learning resources
                </label>
                <input
                  id="resource-search-input"
                  type="text"
                  placeholder="Search resources by title or description..."
                  value={resourceSearch}
                  onChange={(e) => setResourceSearch(e.target.value)}
                />
              </div>

              <div className="toolbar-field">
                <label htmlFor="resource-category-select" className="field-label">
                  Filter by category
                </label>
                <select
                  id="resource-category-select"
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                >
                  <option value="All">All Categories</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat.toLowerCase()} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <p className="muted-note">No learning resources match your search.</p>
            ) : (
              <div className="resources-grid">
                {filteredItems.map((item) => {
                  const isSaving = savingId === item.id;
                  const isDeleting = deletingId === item.id;
                  const isConfirmingDelete = confirmDeleteId === item.id;

                  return (
                    <article key={item.id} className="resource-item-card">
                      {editingId === item.id ? (
                        <div className="edit-resource-form">
                          {editError && (
                            <div className="alert-error" role="alert" style={{ margin: 0 }}>
                              {editError}
                            </div>
                          )}
                          <div className="edit-field">
                            <label htmlFor={`edit-title-${item.id}`} className="field-label">
                              Title
                            </label>
                            <input
                              id={`edit-title-${item.id}`}
                              type="text"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              placeholder="Title"
                              maxLength={MAX_TITLE_LENGTH}
                              disabled={isSaving}
                            />
                          </div>

                          <div className="edit-field">
                            <label htmlFor={`edit-category-${item.id}`} className="field-label">
                              Category
                            </label>
                            <input
                              id={`edit-category-${item.id}`}
                              type="text"
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                              placeholder="Category"
                              maxLength={MAX_CATEGORY_LENGTH}
                              disabled={isSaving}
                            />
                          </div>

                          <div className="edit-field">
                            <label
                              htmlFor={`edit-description-${item.id}`}
                              className="field-label"
                            >
                              Description
                            </label>
                            <textarea
                              id={`edit-description-${item.id}`}
                              rows={3}
                              value={editDescription}
                              onChange={(e) => setEditDescription(e.target.value)}
                              placeholder="Description"
                              maxLength={MAX_DESCRIPTION_LENGTH}
                              disabled={isSaving}
                            />
                          </div>

                          <div className="card-actions">
                            <button
                              type="button"
                              className="button"
                              disabled={isSaving}
                              onClick={() => handleUpdateItem(item.id)}
                            >
                              {isSaving ? 'Saving...' : 'Save'}
                            </button>
                            <button
                              type="button"
                              className="button button--secondary"
                              disabled={isSaving}
                              onClick={cancelEditing}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div>
                            <h3>{item.title}</h3>
                            <p className="resource-category">
                              <strong>Category:</strong> {item.category}
                            </p>
                            <p className="resource-desc">{item.description}</p>
                          </div>

                          <div>
                            <div className="card-actions">
                              <button
                                type="button"
                                className="button"
                                onClick={() => handleSimplifyWithAI(item)}
                                disabled={aiLoadingId === item.id || isDeleting}
                              >
                                {aiLoadingId === item.id
                                  ? 'AI Simplifying...'
                                  : 'Simplify Text (AI)'}
                              </button>

                              {isAdmin && !isConfirmingDelete && (
                                <>
                                  <button
                                    type="button"
                                    className="button button--secondary"
                                    disabled={isDeleting}
                                    onClick={() => startEditing(item)}
                                  >
                                    Edit
                                  </button>

                                  <button
                                    type="button"
                                    className="button button--danger"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteId(item.id)}
                                  >
                                    Delete
                                  </button>
                                </>
                              )}
                            </div>

                            {isAdmin && isConfirmingDelete && (
                              <div className="delete-confirm-bar" role="group" aria-label={`Confirm deletion of ${item.title}`}>
                                <span className="delete-confirm-text">
                                  Delete this resource?
                                </span>
                                <div className="delete-confirm-actions">
                                  <button
                                    type="button"
                                    className="button button--danger-solid"
                                    disabled={isDeleting}
                                    aria-label={`Confirm deleting ${item.title}`}
                                    onClick={() => handleDeleteItem(item.id)}
                                  >
                                    {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                                  </button>
                                  <button
                                    type="button"
                                    className="button button--secondary"
                                    disabled={isDeleting}
                                    aria-label={`Cancel deleting ${item.title}`}
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}

                            {aiErrors[item.id] && (
                              <div
                                className="alert-error"
                                role="alert"
                                style={{ marginTop: '10px' }}
                              >
                                AI Error: {aiErrors[item.id]}
                              </div>
                            )}

                            {aiResults[item.id] && (
                              <div className="ai-result-box">
                                <strong>AI Easy-Read Version:</strong>
                                <p>{aiResults[item.id]}</p>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        <div className={`add-resource-box ${!isAdmin ? 'add-resource-box--locked' : ''}`}>
          <h3>Add New Resource {isAdmin ? '(Admin)' : '(Admin Only)'}</h3>

          {!isAdmin && (
            <p className="locked-hint">
              Log in as an Admin to add learning resources.
            </p>
          )}

          {formError && (
            <div className="alert-error" role="alert">
              {formError}
            </div>
          )}
          {formSuccess && (
            <div className="alert-success" role="status">
              {formSuccess}
            </div>
          )}

          <form onSubmit={handleAddItem} className="add-resource-form" noValidate>
            <fieldset disabled={!isAdmin || isAdding} className="add-resource-fieldset">
              <div className="form-row-two">
                <div className="add-field">
                  <label htmlFor="add-resource-title" className="field-label">
                    Title (required)
                  </label>
                  <input
                    id="add-resource-title"
                    type="text"
                    placeholder="Title (required)"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={MAX_TITLE_LENGTH}
                  />
                </div>

                <div className="add-field">
                  <label htmlFor="add-resource-category" className="field-label">
                    Category
                  </label>
                  <input
                    id="add-resource-category"
                    type="text"
                    placeholder="Category (e.g. Reading Tools)"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    maxLength={MAX_CATEGORY_LENGTH}
                  />
                </div>
              </div>

              <div className="add-field">
                <label htmlFor="add-resource-description" className="field-label">
                  Description
                </label>
                <textarea
                  id="add-resource-description"
                  rows={3}
                  placeholder="Description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={MAX_DESCRIPTION_LENGTH}
                />
              </div>

              <div>
                <button type="submit" className="button" disabled={!isAdmin || isAdding}>
                  {isAdding ? 'Adding...' : 'Add Resource'}
                </button>
              </div>
            </fieldset>
          </form>
        </div>
      </section>

      <section id="about-section" className="content-section section-card">
        <h2>What Is Accessible Learning?</h2>
        <div className="about-columns">
          <p>
            Accessible learning means presenting educational information in ways that different
            students can use. It considers how people read, understand, interact with, and respond
            to learning materials.
          </p>
          <p>
            Some students benefit from shorter explanations, while others may find audio
            pronunciation, larger fonts, or practical examples helpful. Offering different formats
            makes learning more comfortable and flexible.
          </p>
        </div>
      </section>
    </main>
  );
}

export default MainContent;
