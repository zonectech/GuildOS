import net from 'node:net';

/** Check before starting a database or an app; never stop someone else's process. */
export async function assertPortAvailable(port: number, label: string) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${label} port must be between 1 and 65535.`);
  await new Promise<void>((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', (error: NodeJS.ErrnoException) => reject(new Error(error.code === 'EADDRINUSE'
      ? `${label} port ${port} is already in use. Close the existing test terminal before starting another copy.`
      : `${label} could not use port ${port}: ${error.message}`)));
    probe.listen(port, () => probe.close(() => resolve()));
  });
}
