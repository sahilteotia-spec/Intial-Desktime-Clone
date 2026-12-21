#!/bin/bash

if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove 'sr-track' '/usr/bin/sr-track' || true
else
    rm -f '/usr/bin/sr-track'
fi

rm -f '/usr/share/polkit-1/actions/com.steadyrabbit.srtrack.policy'
rm -rf '/usr/lib/sr-track'
