import { Server } from "http";
import app from "./app";
import seedSuperAdmin from "./helpers/seed";
import config from "./config";
import { initializeSocket } from "./socket/socket.server";

async function bootstrap() {
  let server: Server;

  try {
    await seedSuperAdmin();

    // Create HTTP server
    server = app.listen(config.port, () => {
      console.log(`🚀 Server is running on http://localhost:${config.port}`);
    });

    // Initialize Socket.io
    const io = initializeSocket(server);

    // Make io available globally for emitting events from services
    (global as any).io = io;
    console.log("✅ Socket.io initialized");

    const exitHandler = () => {
      if (server) {
        server.close(() => {
          console.log("Server closed gracefully.");
          process.exit(1);
        });
      } else {
        process.exit(1);
      }
    };

    process.on("unhandledRejection", (error) => {
      console.log("Unhandled Rejection detected...");
      if (server) {
        server.close(() => {
          console.log(error);
          process.exit(1);
        });
      } else {
        process.exit(1);
      }
    });
  } catch (error) {
    console.error("Error during server startup:", error);
    process.exit(1);
  }
}

bootstrap();