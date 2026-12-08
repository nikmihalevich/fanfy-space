"""Fixed TCP relay; no client-controlled destination or external API calls."""
import asyncio

MAX_CONNECTIONS = 32
active = 0


async def copy(reader, writer):
    while True:
        chunk = await asyncio.wait_for(reader.read(65536), timeout=30)
        if not chunk:
            if writer.can_write_eof():
                writer.write_eof()
            return
        writer.write(chunk)
        await writer.drain()


async def relay(reader, writer):
    global active
    if active >= MAX_CONNECTIONS:
        writer.close()
        await writer.wait_closed()
        return
    active += 1
    remote = None
    tasks = []
    try:
        remote_reader, remote = await asyncio.wait_for(
            asyncio.open_connection("api", 8765), timeout=3
        )
        tasks = [
            asyncio.create_task(copy(reader, remote)),
            asyncio.create_task(copy(remote_reader, writer)),
        ]
        await asyncio.gather(*tasks)
    except (OSError, TimeoutError, asyncio.IncompleteReadError):
        pass
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        for connection in (remote, writer):
            if connection is not None:
                connection.close()
                try:
                    await connection.wait_closed()
                except OSError:
                    pass
        active -= 1


async def main():
    async with await asyncio.start_server(relay, "0.0.0.0", 8765) as server:
        print("Local TCP relay: fixed destination api:8765.", flush=True)
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
