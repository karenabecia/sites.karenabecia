(()=>{
  'use strict';
  window.UauLessonMaterials={
    list(lesson){
      const pre=Array.isArray(lesson.pre_class_content)?lesson.pre_class_content:[];
      const resources=Array.isArray(lesson.resources)?lesson.resources:[];
      const rows=[...pre,...resources,
        {title:'Material da aula',url:lesson.materials_url},
        {title:'Material complementar da aula',url:lesson.lesson_page_url}];
      const materials=new Map();
      for(const row of rows){
        const url=String(row?.url??'').trim();
        if(!url)continue;
        const title=String(row.title??'').trim();
        let key=url;
        try{key=new URL(url).href}catch{}
        if(!materials.has(key)||(!materials.get(key).title&&title))materials.set(key,{title,url});
      }
      return [...materials.values()];
    }
  };
})();
