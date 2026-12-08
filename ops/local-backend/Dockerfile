FROM python:3.12.16-slim-bookworm
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
COPY ops/local-backend/requirements.lock.txt /app/requirements.lock.txt
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.lock.txt
COPY vendor/fanfy /app/vendor/fanfy
COPY backend /app/backend
COPY ops/local-backend /app/ops/local-backend
EXPOSE 8765
CMD ["python", "-B", "ops/local-backend/bootstrap.py"]
