/* Capa IndexedDB: toda la información personal vive localmente en el dispositivo. */
(function (global) {
  'use strict';
  const DB_NAME = 'noche-a-noche';
  const DB_VERSION = 1;
  let connection;

  function open() {
    if (connection) return Promise.resolve(connection);
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in global)) return reject(new Error('Este navegador no permite IndexedDB.'));
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('events')) {
          const events = db.createObjectStore('events', { keyPath: 'id' });
          events.createIndex('startAt', 'startAt', { unique: false });
          events.createIndex('closed', 'closed', { unique: false });
        }
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      };
      request.onsuccess = () => {
        connection = request.result;
        connection.onversionchange = () => { connection.close(); connection = null; };
        resolve(connection);
      };
      request.onerror = () => reject(request.error || new Error('No se pudo abrir la base de datos.'));
      request.onblocked = () => reject(new Error('Cierra otras pestañas de esta app y vuelve a intentarlo.'));
    });
  }

  function transaction(storeName, mode, action) {
    return open().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let result;
      try { result = action(store); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
      tx.onerror = () => reject(tx.error || new Error('Error al guardar los datos.'));
      tx.onabort = () => reject(tx.error || new Error('La operación se canceló.'));
    }));
  }

  const api = {
    open,
    getAllEvents() {
      return open().then(db => new Promise((resolve, reject) => {
        const request = db.transaction('events', 'readonly').objectStore('events').getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      }));
    },
    getEvent(id) {
      return open().then(db => new Promise((resolve, reject) => {
        const request = db.transaction('events', 'readonly').objectStore('events').get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      }));
    },
    saveEvent(event) { return transaction('events', 'readwrite', store => store.put(event)); },
    saveEvents(events) {
      return open().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction('events', 'readwrite');
        const store = tx.objectStore('events');
        events.forEach(event => store.put(event));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('No se pudieron importar los eventos.'));
        tx.onabort = () => reject(tx.error || new Error('La importación se canceló.'));
      }));
    },
    deleteEvent(id) { return transaction('events', 'readwrite', store => store.delete(id)); },
    clearEvents() {
      return open().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction('events', 'readwrite');
        tx.objectStore('events').clear();
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      }));
    },
    getSettings() {
      return open().then(db => new Promise((resolve, reject) => {
        const request = db.transaction('settings', 'readonly').objectStore('settings').get('app');
        request.onsuccess = () => resolve(request.result ? request.result.value : null);
        request.onerror = () => reject(request.error);
      }));
    },
    saveSettings(value) { return transaction('settings', 'readwrite', store => store.put({ key: 'app', value })); }
  };
  global.NocheDB = api;
})(window);
