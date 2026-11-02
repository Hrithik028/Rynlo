FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN groupadd --gid 10001 relay && useradd --uid 10001 --gid relay --create-home relay \
    && mkdir /data && chown relay:relay /data
WORKDIR /app
COPY --chown=relay:relay hub.py desktop.py remote.py /app/
COPY --chown=relay:relay web/ /app/web/
USER relay
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8787/health', timeout=3)"
CMD ["python","hub.py","--host","0.0.0.0","--port","8787","--state","/data"]
