export function serveHost(host, port) {
  port.onmessage = ({ data: { id, name, args } }) => {
    try {
      const { transfer = [], ...value } = host(name, args);
      port.postMessage({ id, value }, [...new Set(transfer)]);
    } catch (error) {
      port.postMessage({ id, error: { message: error?.message ?? String(error), stack: error?.stack } });
    }
  };
}
