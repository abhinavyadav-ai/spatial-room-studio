import { Innertube, UniversalCache } from 'youtubei.js';
const yt = await Innertube.create({ cache: new UniversalCache(false) });
console.log('warmed up');
const info = await yt.getBasicInfo('DcReCJBxGx8');
console.log('info formats:', info?.streaming_data?.adaptive_formats?.length);
