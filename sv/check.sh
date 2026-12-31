#!/bin/bash
#echo "Starting GIF Check Script"
name="$1"
if [[ -z "$name" ]]; then
  echo "Couldnt check gifs as no screen session name was supplied"
  validArgs=0
fi

if ! screen -list | grep -q "$name"; then
    echo "is not running"
    bash /home/gifs/sv/start.sh "$name"
fi
