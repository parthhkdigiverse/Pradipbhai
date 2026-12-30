import os
import sys
import subprocess
import signal
import time
from pathlib import Path

# Path to root directory and .env
ROOT_DIR = Path(__file__).resolve().parent
ENV_FILE = ROOT_DIR / ".env"

# Fallback helper to load .env without requiring external libraries
def load_root_env():
    if ENV_FILE.exists():
        with open(ENV_FILE, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    key, val = line.split("=", 1)
                    key = key.strip()
                    val = val.strip().strip("'").strip('"')
                    if key not in os.environ:
                        os.environ[key] = val

load_root_env()

BACKEND_PORT = os.getenv("BACKEND_PORT", "8000")
FRONTEND_PORT = os.getenv("FRONTEND_PORT", "5173")

processes = []

def signal_handler(sig, frame):
    print("\n\n🛑 Shutting down both Frontend and Backend servers...")
    for proc in processes:
        if proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass
    sys.exit(0)

# Register Ctrl+C (SIGINT) and SIGTERM handler
signal.signal(signal.SIGINT, signal_handler)
signal.signal(signal.SIGTERM, signal_handler)

def main():
    use_dev_server = "--dev" in sys.argv
    print("=" * 65)
    print("🚀 STARTING ALPHA CREATIVE CRM/ERP (FULL-STACK MONOREPO)")
    print("=" * 65)
    print(f"🔹 Backend Port:  {BACKEND_PORT}")
    if use_dev_server:
        print(f"🔹 Frontend Mode: Vite Dev Server (port {FRONTEND_PORT})")
    else:
        print("🔹 Frontend Mode: Production Build (frontend/dist via npm run build)")
    print(f"🔹 Workspace:     {ROOT_DIR}")
    print("=" * 65)

    # Detect .venv python executable if available
    venv_python = ROOT_DIR / ".venv" / ("Scripts" if os.name == "nt" else "bin") / ("python.exe" if os.name == "nt" else "python")
    if venv_python.exists():
        python_cmd = str(venv_python)
        print(f"🐍 Using Virtual Environment: {venv_python}")
    else:
        python_cmd = sys.executable
        print(f"🐍 Using System Python: {python_cmd}")

    frontend_dir = ROOT_DIR / "frontend"
    npm_cmd = "npm.cmd" if os.name == "nt" else "npm"

    # 1. Build Frontend (common npm run build -> frontend/dist) unless --dev is requested
    if not use_dev_server:
        print("\n🔨 Building Frontend (npm run build)...")
        build_result = subprocess.run(
            [npm_cmd, "run", "build"],
            cwd=frontend_dir,
            env=os.environ.copy(),
        )
        if build_result.returncode != 0:
            print(f"❌ Frontend build failed with exit code {build_result.returncode}.")
            sys.exit(build_result.returncode)

    # 2. Start FastAPI Backend Process (also serves frontend/dist in production/build mode)
    backend_dir = ROOT_DIR / "backend"
    print("\n📦 Launching FastAPI Backend...")

    backend_proc = subprocess.Popen(
        [python_cmd, "run.py"],
        cwd=backend_dir,
        env=os.environ.copy()
    )
    processes.append(backend_proc)

    frontend_proc = None
    if use_dev_server:
        time.sleep(1)
        print("🎨 Launching Vite React Frontend (dev mode)...\n")
        frontend_proc = subprocess.Popen(
            [npm_cmd, "run", "dev"],
            cwd=frontend_dir,
            env=os.environ.copy()
        )
        processes.append(frontend_proc)

    print("-" * 65)
    if use_dev_server:
        print(f"✅ Backend API running at: http://localhost:{BACKEND_PORT}")
        print(f"✅ Frontend Dev running at: http://localhost:{FRONTEND_PORT}")
    else:
        print(f"✅ App & API (built frontend/dist) running at: http://localhost:{BACKEND_PORT}")
    print("👉 Press Ctrl+C at any time to stop.")
    print("-" * 65 + "\n")

    # Monitor running processes
    try:
        while True:
            time.sleep(1)
            if backend_proc.poll() is not None:
                code = backend_proc.poll()
                print(f"⚠️ [Backend Alert] FastAPI backend process exited unexpectedly with code {code}.")
                signal_handler(None, None)
                break
            if frontend_proc is not None and frontend_proc.poll() is not None:
                code = frontend_proc.poll()
                print(f"⚠️ [Frontend Alert] Vite frontend process exited unexpectedly with code {code}.")
                signal_handler(None, None)
                break
    except KeyboardInterrupt:
        signal_handler(None, None)

if __name__ == "__main__":
    main()
