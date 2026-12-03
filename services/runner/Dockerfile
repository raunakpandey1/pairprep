FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 g++ openjdk-17-jdk-headless \
    && rm -rf /var/lib/apt/lists/*
COPY sandbox.py bounded.py /opt/pairprep/
ENV LANG=C.UTF-8
ENTRYPOINT ["/usr/bin/python3", "-I", "-B", "/opt/pairprep/sandbox.py"]
