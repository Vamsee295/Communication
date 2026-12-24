import net from "node:net";

// Unit tests must never reach a real service: every outgoing connection fails here, whatever
// addresses or keys are around. For a database, use tests/mocks/test-database.ts.
net.Socket.prototype.connect = function () {
  throw new Error("Unit tests can't open network connections. Use a stand-in (see tests/mocks).");
};
