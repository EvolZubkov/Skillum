# Test desktop for the sim recorder: ALT p10, KDE Plasma 5 on X11 inside TigerVNC.
FROM alt:p10
RUN apt-get update && apt-get install -y \
      plasma5-kwin plasma5-workspace \
      tigervnc-server xdotool xprop \
      mesa-dri-drivers xorg-dri-swrast \
      python3 \
    && apt-get clean && rm -rf /var/lib/apt/lists/*
# DejaVu Sans is on every ALT Workstation K (the boot splash depends on it); the recorder
# draws its X11 text with it, so the comparison with the wireframe needs it here too.
RUN mkdir -p /var/lib/apt/lists/partial && apt-get update && apt-get install -y fonts-ttf-dejavu \
    && apt-get clean && rm -rf /var/lib/apt/lists/*
RUN useradd -m tester
COPY start.sh /usr/local/bin/start.sh
RUN chmod +x /usr/local/bin/start.sh
USER tester
ENV DISPLAY=:1 XDG_SESSION_TYPE=x11 LIBGL_ALWAYS_SOFTWARE=1
EXPOSE 5901
CMD ["/usr/local/bin/start.sh"]
