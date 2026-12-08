"""The bridge keeps using loopback; no API port is published on the host."""
import asyncio
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "local-backend"))
from relay import relay


async def main():
    async with await asyncio.start_server(relay, "127.0.0.1", 8765) as server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
