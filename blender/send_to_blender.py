"""
Run Python inside the open Blender through the MCP for Blender add-on socket
(the add-on must be enabled and its server running, default port 9876).

    python3 blender/send_to_blender.py blender/build_office.py          # run a script file
    python3 blender/send_to_blender.py -c "print(len(bpy.data.objects))"  # run a snippet

Whatever the code prints is echoed back here.
"""
import json
import os
import socket
import sys

HOST = os.environ.get("BLENDER_HOST", "localhost")
PORT = int(os.environ.get("BLENDER_PORT", "9876"))


def send(code, timeout=900):
    with socket.create_connection((HOST, PORT), timeout=timeout) as s:
        s.sendall(json.dumps({"type": "execute_code", "params": {"code": code}}).encode())
        buf = b""
        while True:
            chunk = s.recv(1 << 16)
            if not chunk:
                break
            buf += chunk
            try:
                return json.loads(buf)
            except ValueError:
                continue
    raise RuntimeError("Blender closed the connection without a reply")


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    if args[0] == "-c":
        code = args[1]
    else:
        path = os.path.abspath(args[0])
        # run the file as a script so __file__ (and paths relative to it) work
        code = (
            f"__file__ = {path!r}\n"
            f"__name__ = '__main__'\n"
            f"exec(compile(open(__file__).read(), __file__, 'exec'))\n"
        )
    reply = send(code)
    if reply.get("status") != "success":
        message = reply.get("message", reply)
        try:
            err = json.loads(message)
            print(err.get("traceback", message), file=sys.stderr)
        except (TypeError, ValueError):
            print(message, file=sys.stderr)
        sys.exit(1)
    print(reply["result"].get("result", ""), end="")


if __name__ == "__main__":
    main()
