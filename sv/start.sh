#!/bin/bash
name="${1:-gifs}"
if [[ -z "$name" ]]; then
  echo "Couldnt start rider as no screen session name was supplied"
  validArgs=0
fi

cd /home/gifs && screen -dmSL "$name" bun /home/gifs
