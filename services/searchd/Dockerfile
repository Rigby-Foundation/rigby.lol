FROM golang:1.25-alpine AS builder
WORKDIR /src

COPY services/searchd/go.mod ./
COPY services/searchd/ ./
RUN go mod tidy && CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/searchd ./cmd/searchd

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=builder /out/searchd /usr/local/bin/searchd

ENV LISTEN_ADDR=:8094
ENV SSD_DIR=/data/ssd
ENV HDD_DIR=/data/hdd
ENV RAM_CACHE_MAX_MB=256
ENV SSD_CACHE_MAX_MB=2048
ENV CRAWL_WORKERS=10

EXPOSE 8094
ENTRYPOINT ["/usr/local/bin/searchd"]
