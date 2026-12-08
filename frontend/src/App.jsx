import { useState } from 'react';
import { downloadGateway } from './services/downloadGateway';

export function App() {
  const [urlInput, setUrlInput] = useState('');
  const [rootExpanded, setRootExpanded] = useState(true);
  const [tracks, setTracks] = useState([]);
  // История изменений: хранит черновики правок по trackId до общего подтверждения
  const [changeHistory, setChangeHistory] = useState([]);
  const [commitMessage, setCommitMessage] = useState('');
  const [isCommitting, setIsCommitting] = useState(false);

  const isAnyDownloading = tracks.some((t) => t.status === 'downloading');
  const hasDownloadedTracks = tracks.some((t) => t.status === 'ready');

  const rootTitle =
    tracks.length === 0
      ? 'Очередь загрузок пуста'
      : isAnyDownloading
      ? 'Скачивается...'
      : 'Всё скачалось';

  // Записываем шаг в историю изменений (без отправки на сервер)
  function recordChange(trackId, patch, summary) {
    setTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, ...patch } : t))
    );
    setChangeHistory((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        trackId,
        summary,
        patch,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
    setCommitMessage('');
  }

  async function handleAddTrack(e) {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;

    const id = String(Date.now() + Math.random());
    const newTrack = {
      id,
      url: trimmed,
      title: trimmed,
      status: 'downloading',
      expanded: false,
      artist: '',
      genre: '',
      startSec: 0,
      endSec: 0,
    };

    setTracks((prev) => [...prev, newTrack]);
    setRootExpanded(true);
    setUrlInput('');
    setCommitMessage('');

    try {
      const downloaded = await downloadGateway.startTrackDownload(trimmed);
      setTracks((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                status: 'ready',
                title: downloaded.title,
                artist: downloaded.artist,
                genre: downloaded.genre,
                startSec: downloaded.startSec,
                endSec: downloaded.endSec,
              }
            : t
        )
      );
    } catch {
      setTracks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: 'error' } : t))
      );
    }
  }

  function toggleTrackExpand(id) {
    setTracks((prev) =>
      prev.map((t) => {
        if (t.id !== id || t.status !== 'ready') return t;
        return { ...t, expanded: !t.expanded };
      })
    );
  }

  async function handleConfirmAll() {
    if (changeHistory.length === 0) return;
    setIsCommitting(true);
    try {
      await downloadGateway.commitChanges(changeHistory);
      setChangeHistory([]);
      setCommitMessage('Изменения подтверждены и отправлены (локально/мок).');
    } finally {
      setIsCommitting(false);
    }
  }

  return (
    <div style={{ maxWidth: 680, margin: '32px auto', fontFamily: 'sans-serif', padding: '0 16px' }}>
      <h2>Загрузчик и редактор треков</h2>

      <form onSubmit={handleAddTrack} style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        <input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Вставьте ссылку на трек..."
          required
          style={{ flex: 1, padding: 8 }}
        />
        <button type="submit" style={{ padding: '8px 16px' }}>
          Скачать
        </button>
      </form>

      {/* Корневая плашка */}
      <div style={{ border: '1px solid #ccc', borderRadius: 8, padding: 12 }}>
        <button
          type="button"
          onClick={() => setRootExpanded((v) => !v)}
          style={{
            width: '100%',
            display: 'flex',
            justifyContent: 'space-between',
            fontWeight: 'bold',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 4,
          }}
        >
          <span>{rootTitle}</span>
          <span>{rootExpanded ? '▲' : '▼'}</span>
        </button>

        {rootExpanded && (
          <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {tracks.map((track) => {
              const isReady = track.status === 'ready';
              return (
                <div
                  key={track.id}
                  style={{ border: '1px solid #e0e0e0', borderRadius: 6, padding: 10 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong>{track.title}</strong>{' '}
                      <span style={{ fontSize: 12, color: '#666' }}>
                        ({track.status === 'downloading' ? 'скачивается...' : 'скачан'})
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={!isReady}
                      onClick={() => toggleTrackExpand(track.id)}
                      title={isReady ? 'Изменить теги и отрезок' : 'Доступно после скачивания'}
                    >
                      {track.expanded ? 'Свернуть' : 'Развернуть'}
                    </button>
                  </div>

                  {isReady && track.expanded && (
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed #ddd' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <label>
                          Название:
                          <input
                            type="text"
                            value={track.title}
                            onChange={(e) =>
                              recordChange(
                                track.id,
                                { title: e.target.value },
                                `Название -> "${e.target.value}"`
                              )
                            }
                            style={{ width: '100%', padding: 6, marginTop: 4 }}
                          />
                        </label>
                        <label>
                          Исполнитель / тег:
                          <input
                            type="text"
                            value={track.artist}
                            onChange={(e) =>
                              recordChange(
                                track.id,
                                { artist: e.target.value },
                                `Тег исполнителя -> "${e.target.value}"`
                              )
                            }
                            style={{ width: '100%', padding: 6, marginTop: 4 }}
                          />
                        </label>
                        <label>
                          Начало (сек):
                          <input
                            type="number"
                            min={0}
                            value={track.startSec}
                            onChange={(e) =>
                              recordChange(
                                track.id,
                                { startSec: Number(e.target.value) },
                                `Начало отрезка -> ${e.target.value}с`
                              )
                            }
                            style={{ width: '100%', padding: 6, marginTop: 4 }}
                          />
                        </label>
                        <label>
                          Конец (сек):
                          <input
                            type="number"
                            min={0}
                            value={track.endSec}
                            onChange={(e) =>
                              recordChange(
                                track.id,
                                { endSec: Number(e.target.value) },
                                `Конец отрезка -> ${e.target.value}с`
                              )
                            }
                            style={{ width: '100%', padding: 6, marginTop: 4 }}
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* История несохранённых изменений и общее подтверждение */}
      {hasDownloadedTracks && (
        <div style={{ marginTop: 18, border: '1px solid #ddd', borderRadius: 8, padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>История изменений ({changeHistory.length})</strong>
            <button
              type="button"
              disabled={changeHistory.length === 0 || isCommitting}
              onClick={handleConfirmAll}
              style={{ padding: '8px 14px' }}
            >
              {isCommitting ? 'Подтверждаю...' : 'Подтвердить всё'}
            </button>
          </div>

          {changeHistory.length > 0 ? (
            <ul style={{ marginTop: 8, paddingLeft: 18, fontSize: 13 }}>
              {changeHistory.slice(-8).map((item) => (
                <li key={item.id}>
                  [{item.timestamp}] {item.summary}
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ fontSize: 13, color: '#666', marginTop: 8 }}>
              Неотправленных правок пока нет.
            </p>
          )}

          {commitMessage && (
            <p style={{ color: 'green', fontSize: 14, marginTop: 8 }}>{commitMessage}</p>
          )}
        </div>
      )}
    </div>
  );
}