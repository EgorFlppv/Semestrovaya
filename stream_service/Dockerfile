FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir fastapi "hypercorn[h3]"

COPY main.py ./
COPY api ./api
COPY services ./services
COPY tracks ./tracks
COPY certs ./certs

EXPOSE 8443/tcp 8443/udp

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD python -c "import urllib.request, ssl; ctx = ssl._create_unverified_context(); r = urllib.request.urlopen('https://127.0.0.1:8443/health', context=ctx, timeout=3); assert r.status == 200"

CMD ["hypercorn", "main:app", "--bind", "0.0.0.0:8443", "--quic-bind", "0.0.0.0:8443", "--certfile", "certs/cert.pem", "--keyfile", "certs/key.pem"]