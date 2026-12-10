# Turbo runtime contracts

- A Turbo PTY exposes its process ID through the read-only node-pty interface. Before its async create request completes it has the existing placeholder, then the getter reflects the backend PID. Writes accept string or buffered UTF-8, retaining ordering until the socket opens.
- The local window controller returns the V4 snapshot acknowledgement (subscription ID, mode, epoch). Its snapshot frames carry version 1 on the payload and the sequence on the frame envelope. Subscribe, resync and mutation notifications retain the existing snapshot behavior and service ownership; list contents still come from the underlying task service.
