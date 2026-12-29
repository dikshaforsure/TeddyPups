FROM python:latest
WORKDIR /app
COPY . .
RUN pip install -r requirements.txt
ARG DATABASE_PASSWORD
ENV DATABASE_PASSWORD=$DATABASE_PASSWORD
EXPOSE 8000
CMD uvicorn app:app --host 0.0.0.0 --port 8080
