// Временный адаптер: имитирует скачивание и сохранение правок.
// Когда появится реальный API, замените реализацию функций здесь.

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export const downloadGateway = {
    // Имитирует скачивание одного трека по ссылке
    async startTrackDownload(url) {
        await delay(1500); // имитация загрузки
        const cleanName = url.split('/').filter(Boolean).pop() || 'track';
        return {
            title: decodeURIComponent(cleanName).replace(/\.[^/.]+$/, ''),
            artist: 'Неизвестный исполнитель',
            genre: '',
            startSec: 0,
            endSec: 180,
        };
    },

    // Имитирует финальную отправку всей истории изменений
    async commitChanges(historyEntries) {
        await delay(600);
        console.log('Отправка истории изменений (мок):', historyEntries);
        return { ok: true, count: historyEntries.length };
    },
};