import type { RawArticleRecord } from "@/lib/db/types";

const rules: [string,string,string,RegExp][] = [
  ["school","教育校园","amber",/学校|学生|学习|课堂|校园|大学|听课|实习|教育|student|school|university|classroom/i],
  ["sport","体育运动","amber",/运动|体育|球赛|奥运|足球|篮球|匹克球|sports?|fitness|olympic|football|basketball/i],
  ["finance","经济财经","violet",/贸易|经济|股市|金融|关税|银行|存款|投资|finance|economic|trade|tariff|banking/i],
  ["health","医疗健康","amber",/健康|肌肉|药物|药品|医保|疾病|癌症|过敏|临床|阿尔茨海默|health|disease|medical|alzheimer/i],
  ["life","生活美食","amber",/美食|家庭|成长|早餐|煎饼|心理|育儿|餐桌|饮食|消费|甜品|breakfast|food|family|dessert|candy|parenting/i],
  ["heritage","历史考古","violet",/考古|建筑|文物|历史|古代|博物馆|遗产|archaeolog|museum|ancient|heritage|cathedral|restoration/i],
  ["culture","旅行见闻","violet",/旅行|旅游|游客|文化对话|两种文化|游记|travel|touris|cultural exchange/i],
  ["art","文化艺术","violet",/文化交流|艺术|音乐|诗歌|诗人|设计|文学|歌手|舞台|绘画|music|poet|painting|masterpiece|\bart\b/i],
  ["digital","互联网","violet",/网络安全|隐私|数据泄露|数据安全|短视频|社交媒体|网络系统|cyber|privacy|social media|data breach/i],
  ["tech","科技创新","violet",/人工智能|芯片|无人机|英伟达|智能驾驶|计算机|机器人|科技|创业|technology|robot|self-driving|\ba\.?i\b|chatbot|computer/i],
  ["public","社会民生","violet",/法律|执法|警察|监管|交通|救援|事故|公益|社区|乡村|志愿|法律|lawsuit|airport|volunteer|community|crime/i],
  ["world","国际时事","violet",/首相|总统|贸易|峰会|国际关系|外交|战争|乌克兰|会晤|关税|外交官|g20|summit|diplomat|president|migrant|war\b/i],
  ["wildlife","动物植物","jade",/生态|动物|植物|海洋|海豹|化石|野生|蜗牛|生物|wildlife|animal|fossil|cougar|scorpion|ocean|species/i],
  ["earth","环境气候","jade",/气候|环保|环境|地震|气旋|气象|地球起源|自然灾害|可持续|climate|earthquake|recycling|pollution|earth’s oldest/i],
  ["space","科学探索","jade",/宇宙|星系|行星|天文|卫星|望远镜|太空|物理|化学|科学研究|航天|太阳系|nasa|space\b|planet|astronom|solar|physics|chemistry/i],
];
export const themes=rules.map(([id,label,tone])=>({id,label,tone}));
export function classify(a:RawArticleRecord){
  const text=[a.title_zh,a.title,...a.keywords.flatMap(k=>[k.zh,k.en])].join(" ");
  const aTitle=[a.title_zh,a.title].join(" ");
  const matched=rules.filter(([, , ,pattern])=>pattern.test(text))
    .sort((a,b)=>Number(b[3].test(aTitle))-Number(a[3].test(aTitle))).map(([id])=>id);
  if(matched.length)return matched;
  const fallback={science:"space",technology:"tech",culture:"art",china:"public",world:"world",general:"public"};
  return [fallback[a.category]];
}
