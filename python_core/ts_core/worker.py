"""Subprocess JSON-line WorkerManager with instant hard interrupt & respawn."""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import threading
import uuid
from pathlib import Path
from typing import Any, Callable

WORKER_SCRIPT = Path(__file__).resolve().parent / "worker_proc.py"


class WorkerManager:
    """Manages isolated scientific Python subprocess over UTF-8 JSON lines (no mp.spawn/DuplicateHandle)."""

    def __init__(self) -> None:
        self._proc: subprocess.Popen[bytes] | None = None
        self._reader_thread: threading.Thread | None = None
        self._stop_reader = threading.Event()
        self._stdin_lock = threading.Lock()

        self._lock = asyncio.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._pending: dict[str, asyncio.Future[dict[str, Any]]] = {}
        self._state: str = "idle"
        self._active_task_id: str | None = None
        self._event_cb: Callable[[dict[str, Any]], None] | None = None
        self._versions_cache: dict[str, Any] = {}
        self._generation = 0

    def set_event_callback(self, cb: Callable[[dict[str, Any]], None]) -> None:
        self._event_cb = cb

    def _emit(self, payload: dict[str, Any]) -> None:
        if self._event_cb:
            try:
                self._event_cb(payload)
            except Exception:
                pass

    @property
    def state(self) -> str:
        return self._state

    @property
    def alive(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def start(self) -> None:
        if self.alive:
            return
        self._generation += 1
        gen = self._generation
        self._stop_reader.clear()

        env = os.environ.copy()
        env["PYTHONUTF8"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"

        creationflags = 0x08000000 if sys.platform == "win32" else 0
        self._proc = subprocess.Popen(
            [sys.executable, "-u", str(WORKER_SCRIPT)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            env=env,
            creationflags=creationflags,
        )
        stdout_pipe = self._proc.stdout
        assert stdout_pipe is not None
        self._reader_thread = threading.Thread(
            target=self._reader_loop,
            args=(stdout_pipe, gen),
            daemon=True,
            name=f"tensorsheet-worker-reader-{gen}",
        )
        self._reader_thread.start()
        self._state = "idle"

    def _reader_loop(self, stdout_pipe: Any, gen: int) -> None:
        while not self._stop_reader.is_set() and gen == self._generation:
            raw_line = stdout_pipe.readline()
            if not raw_line:
                break
            s = raw_line.decode("utf-8", errors="replace").strip()
            if not s:
                continue
            try:
                msg = json.loads(s)
            except json.JSONDecodeError:
                continue
            if not isinstance(msg, dict):
                continue
            mtype = msg.get("type")
            if mtype == "stdout":
                self._emit(msg)
            elif mtype == "result":
                task_id = msg.get("taskId")
                fut = self._pending.pop(task_id, None) if task_id else None
                if fut is not None and not fut.done() and self._loop is not None:
                    self._loop.call_soon_threadsafe(fut.set_result, msg)

    def _terminate_proc(self, timeout: float = 1.5) -> None:
        self._stop_reader.set()
        proc = self._proc
        self._proc = None
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=timeout)
            except Exception:
                pass
            if proc.poll() is None:
                try:
                    proc.kill()
                    proc.wait(timeout=1.0)
                except Exception:
                    pass
        if proc is not None:
            for stream in (proc.stdin, proc.stdout, proc.stderr):
                if stream is not None:
                    try:
                        stream.close()
                    except Exception:
                        pass

    def shutdown(self) -> None:
        proc = self._proc
        if proc is not None and proc.poll() is None and proc.stdin is not None:
            try:
                with self._stdin_lock:
                    proc.stdin.write(b'{"cmd":"shutdown"}\n')
                    proc.stdin.flush()
            except Exception:
                pass
        self._terminate_proc(timeout=1.0)
        self._fail_pending("Worker shut down")
        self._state = "idle"

    def _fail_pending(self, reason: str) -> None:
        pending = list(self._pending.items())
        self._pending.clear()
        for tid, fut in pending:
            if not fut.done() and self._loop is not None:
                self._loop.call_soon_threadsafe(
                    fut.set_result,
                    {
                        "type": "result",
                        "taskId": tid,
                        "ok": False,
                        "interrupted": True,
                        "cachedType": "error",
                        "cachedValue": "#INTERRUPTED",
                        "error": reason,
                        "stdout": "",
                        "refs": [],
                    },
                )

    def interrupt(self) -> dict[str, Any]:
        interrupted_task = self._active_task_id
        self._state = "restarting"
        self._emit({"type": "status", "state": "restarting", "taskId": interrupted_task})
        self._terminate_proc(timeout=1.5)
        self._fail_pending("Execution interrupted by user")
        self.start()
        self._active_task_id = None
        self._state = "idle"
        self._emit({"type": "status", "state": "idle", "taskId": interrupted_task})
        return {"ok": True, "restarted": True, "interruptedTaskId": interrupted_task}

    async def execute(self, payload: dict[str, Any], timeout: float = 120.0) -> dict[str, Any]:
        self._loop = asyncio.get_running_loop()
        async with self._lock:
            if not self.alive:
                self.start()
            proc = self._proc
            assert proc is not None and proc.stdin is not None
            task_id = uuid.uuid4().hex
            payload = {**payload, "taskId": task_id}
            fut: asyncio.Future[dict[str, Any]] = self._loop.create_future()
            self._pending[task_id] = fut
            self._active_task_id = task_id
            if payload.get("cmd") != "health":
                self._state = "busy"
                self._emit({"type": "status", "state": "busy", "taskId": task_id})
            try:
                line = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
                with self._stdin_lock:
                    proc.stdin.write(line)
                    proc.stdin.flush()
                result = await asyncio.wait_for(fut, timeout=timeout)
                if payload.get("cmd") == "health" and result.get("ok"):
                    self._versions_cache = result.get("versions", {})
                return result
            except asyncio.TimeoutError:
                self.interrupt()
                return {
                    "ok": False,
                    "interrupted": True,
                    "error": f"Execution timed out after {timeout:.0f}s (worker restarted).",
                    "stdout": "",
                    "refs": [],
                }
            finally:
                self._pending.pop(task_id, None)
                if self._active_task_id == task_id:
                    self._active_task_id = None
                if self._state == "busy":
                    self._state = "idle"
                    self._emit({"type": "status", "state": "idle", "taskId": task_id})

    async def health(self) -> dict[str, Any]:
        if not self.alive:
            self.start()
        if not self._versions_cache:
            res = await self.execute({"cmd": "health"}, timeout=60.0)
            if not res.get("ok"):
                return {
                    "alive": self.alive,
                    "state": self._state,
                    "python": sys.version.split()[0],
                    "packages": {},
                    "error": res.get("error"),
                }
        return {
            "alive": self.alive,
            "state": self._state,
            "python": self._versions_cache.get("python", sys.version.split()[0]),
            "cjkFont": self._versions_cache.get("cjkFont", "DejaVu Sans"),
            "packages": {
                k: v for k, v in self._versions_cache.items() if k not in ("python", "cjkFont")
            },
        }
