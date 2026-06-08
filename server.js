const express = require('express');
const multer = require('multer');
const fs = require('fs');
const axios = require('axios');
const FormData = require('form-data');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const cors = require('cors');

ffmpeg.setFfmpegPath(ffmpegPath);

const app = express();
app.use(cors());
app.use(express.static('public'));

const upload = multer({ dest: 'uploads/' });

const GROQ_KEY = process.env.GROQ_KEY;

function secToSrt(sec){
 const h = String(Math.floor(sec/3600)).padStart(2,'0');
 const m = String(Math.floor((sec%3600)/60)).padStart(2,'0');
 const s = String(Math.floor(sec%60)).padStart(2,'0');
 const ms = String(Math.floor((sec%1)*1000)).padStart(3,'0');
 return `${h}:${m}:${s},${ms}`;
}

app.post('/translate', upload.single('video'), async(req,res)=>{
 try{
   const videoPath = req.file.path;
   const audioPath = videoPath + '.mp3';
   const srtPath = videoPath + '.srt';
   const outPath = videoPath + '-translated.mp4';

   await new Promise((resolve,reject)=>{
     ffmpeg(videoPath)
      .noVideo()
      .audioCodec('libmp3lame')
      .save(audioPath)
      .on('end',resolve)
      .on('error',reject);
   });

   const form = new FormData();
   form.append('file', fs.createReadStream(audioPath));
   form.append('model', 'whisper-large-v3');
   form.append('response_format', 'verbose_json');
   form.append('timestamp_granularities[]', 'segment');

   const groq = await axios.post(
     'https://api.groq.com/openai/v1/audio/transcriptions',
     form,
     {
       headers:{
         ...form.getHeaders(),
         Authorization:`Bearer ${GROQ_KEY}`
       },
       maxBodyLength: Infinity
     }
   );

   const segments = groq.data.segments || [];

   let srt = '';
   segments.forEach((s,i)=>{
     srt += `${i+1}\n`;
     srt += `${secToSrt(s.start)} --> ${secToSrt(s.end)}\n`;
     srt += `${s.text}\n\n`;
   });

   fs.writeFileSync(srtPath,srt);

   await new Promise((resolve,reject)=>{
     ffmpeg(videoPath)
      .videoFilters(`subtitles=${srtPath}`)
      .outputOptions('-preset veryfast')
      .save(outPath)
      .on('end',resolve)
      .on('error',reject);
   });

   res.download(outPath,'translated_movie.mp4');

 }catch(err){
   console.error(err);
   res.status(500).json({error:err.message});
 }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=> console.log('Server running on '+PORT));
