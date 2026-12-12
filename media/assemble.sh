#!/bin/sh
# Concatenate the seven rendered scenes, lay the narration under them at the
# scene starts, normalise loudness, and write the final MP4.
#   sh assemble.sh   ->  ../video/garim-demo-1m58.mp4
set -e
cd "$(dirname "$0")"
printf "file 'build/s1.mp4'\nfile 'build/s2.mp4'\nfile 'build/s3a.mp4'\nfile 'build/s3b.mp4'\nfile 'build/s4.mp4'\nfile 'build/s5.mp4'\nfile 'build/s6.mp4'\n" > build/list.txt
ffmpeg -y -v error -f concat -safe 0 -i build/list.txt -c copy build/video.mp4
ffmpeg -y -v error -i build/video.mp4 \
  -i audio/s1.mp3 -i audio/s2.mp3 -i audio/s3a.mp3 -i audio/s3b.mp3 -i audio/s4.mp3 -i audio/s5.mp3 -i audio/s6.mp3 \
  -filter_complex "\
[1:a]adelay=600|600[a1];[2:a]adelay=13800|13800[a2];[3:a]adelay=41600|41600[a3];\
[4:a]adelay=53600|53600[a4];[5:a]adelay=70100|70100[a5];[6:a]adelay=92100|92100[a6];\
[7:a]adelay=110100|110100[a7];\
[a1][a2][a3][a4][a5][a6][a7]amix=inputs=7:normalize=0:duration=longest,\
loudnorm=I=-16:TP=-1.5:LRA=11,apad=whole_dur=118.5,aformat=channel_layouts=stereo[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k build/garim-demo-raw.mp4
mkdir -p ../video
cp build/garim-demo-raw.mp4 ../video/garim-demo-1m58.mp4
ffprobe -v error -show_entries format=duration,size \
  -show_entries stream=codec_name,width,height,r_frame_rate -of default=nw=1 ../video/garim-demo-1m58.mp4
