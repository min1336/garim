set -e
cd "$(dirname "$0")"
printf "file 'build/s1.mp4'\nfile 'build/s2.mp4'\nfile 'build/s3a.mp4'\nfile 'build/s3b.mp4'\nfile 'build/s4.mp4'\nfile 'build/s5.mp4'\nfile 'build/s6.mp4'\n" > build/list.txt
ffmpeg -y -v error -f concat -safe 0 -i build/list.txt -c copy build/video.mp4
ffmpeg -y -v error -i build/video.mp4 \
  -i audio/s1.mp3 -i audio/s2.mp3 -i audio/s3a.mp3 -i audio/s3b.mp3 -i audio/s4.mp3 -i audio/s5.mp3 -i audio/s6.mp3 \
  -filter_complex "\
[1:a]adelay=600|600,volume=1.0[a1];\
[2:a]adelay=13800|13800[a2];\
[3:a]adelay=45600|45600[a3];\
[4:a]adelay=57800|57800[a4];\
[5:a]adelay=75600|75600[a5];\
[6:a]adelay=99800|99800[a6];\
[7:a]adelay=119600|119600[a7];\
[a1][a2][a3][a4][a5][a6][a7]amix=inputs=7:normalize=0:duration=longest,loudnorm=I=-16:TP=-1.5:LRA=11[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -shortest build/garim-demo-raw.mp4
ffprobe -v error -show_entries format=duration,size -show_entries stream=codec_name,width,height,r_frame_rate,channels -of default=nw=1 build/garim-demo-raw.mp4
