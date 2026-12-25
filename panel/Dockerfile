FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN pip install --no-cache-dir aiohttp==3.12.15 Telethon==1.42.0 qrcode[pil]==8.2 && useradd -u 10001 -M panel
WORKDIR /app
COPY panel.py index.html app.js style.css test_panel.py test_routes.py ./
RUN chmod 0644 /app/panel.py /app/index.html /app/app.js /app/style.css /app/test_panel.py /app/test_routes.py
USER 10001:10001
EXPOSE 8080
CMD ["python","panel.py"]