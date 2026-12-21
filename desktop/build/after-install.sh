#!/bin/bash

if type update-alternatives 2>/dev/null >&1; then
    if [ -L '/usr/bin/sr-track' -a -e '/usr/bin/sr-track' -a "`readlink '/usr/bin/sr-track'`" != '/etc/alternatives/sr-track' ]; then
        rm -f '/usr/bin/sr-track'
    fi
    update-alternatives --install '/usr/bin/sr-track' 'sr-track' '/opt/SR TRACK/sr-track' 100 || ln -sf '/opt/SR TRACK/sr-track' '/usr/bin/sr-track'
else
    ln -sf '/opt/SR TRACK/sr-track' '/usr/bin/sr-track'
fi

chmod 4755 '/opt/SR TRACK/chrome-sandbox' 2>/dev/null || true

if [ -f '/opt/SR TRACK/resources/polkit/com.steadyrabbit.srtrack.policy' ]; then
    install -d /usr/share/polkit-1/actions
    tr -d '\r' < '/opt/SR TRACK/resources/polkit/com.steadyrabbit.srtrack.policy' > '/usr/share/polkit-1/actions/com.steadyrabbit.srtrack.policy'
    chmod 0644 '/usr/share/polkit-1/actions/com.steadyrabbit.srtrack.policy'
fi

if [ -f '/opt/SR TRACK/resources/polkit/apply-update' ]; then
    install -d /usr/lib/sr-track
    tr -d '\r' < '/opt/SR TRACK/resources/polkit/apply-update' > '/usr/lib/sr-track/apply-update'
    chmod 0755 '/usr/lib/sr-track/apply-update'
fi

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi

if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi
