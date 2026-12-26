const EventEmitter = require('events');

class RealtimeHub extends EventEmitter {
  constructor() {
    super();
    this.clients = new Set();
  }

  addClient(res, user) {
    const client = { res, user };
    this.clients.add(client);
    res.on('close', () => {
      this.clients.delete(client);
    });
  }

  broadcast(event, data, filterFn = null) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.clients) {
      try {
        if (!filterFn || filterFn(client.user)) {
          client.res.write(payload);
        }
      } catch (_) {
        this.clients.delete(client);
      }
    }
  }
}

module.exports = new RealtimeHub();
