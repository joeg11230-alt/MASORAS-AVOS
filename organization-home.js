(()=>{
  function arrangeHome(){
    const nav=document.querySelector('nav');
    const app=document.querySelector('#app');
    if(!nav||!app)return;

    const folder=nav.querySelector('#kitchenFolder');
    let inventory=nav.querySelector('.tab[data-tab="inventory"]');
    if(folder&&inventory){nav.insertBefore(inventory,folder);folder.remove();inventory.style.width='';}

    const profile=nav.querySelector('.tab[data-tab="profile"]');
    const officeHub=nav.querySelector('#officeMainTab');
    inventory=nav.querySelector('.tab[data-tab="inventory"]');
    const kitchenHub=nav.querySelector('#kitchenMainTab');
    const buildingAccessHub=nav.querySelector('#buildingAccessMainTab');
    const hvacHub=nav.querySelector('#hvacMainTab');
    const dwSpectrumHub=nav.querySelector('#dwSpectrumMainTab');
    const maintenanceInventory=nav.querySelector('.tab[data-tab="maintenanceInventory"]');
    const maintenanceHub=nav.querySelector('#maintenanceMainTab');
    const hallHub=nav.querySelector('#hallMainTab');
    const transportationHub=nav.querySelector('#transportationMainTab');
    const needs=nav.querySelector('.tab[data-tab="needs"]');
    const queues=nav.querySelector('.tab[data-tab="queues"]');
    const receiving=nav.querySelector('.tab[data-tab="receiving"]');
    const vendors=nav.querySelector('.tab[data-tab="vendors"]');

    if(profile) profile.textContent='Organization Profile';
    if(officeHub)officeHub.textContent='Office';
    if(inventory){inventory.textContent='Inventory';inventory.hidden=!!kitchenHub;inventory.style.display=kitchenHub?'none':'';}
    if(kitchenHub)kitchenHub.textContent='Kitchen';
    if(buildingAccessHub)buildingAccessHub.textContent='Building Access';
    if(maintenanceInventory){maintenanceInventory.textContent='Inventory';maintenanceInventory.hidden=!!maintenanceHub;maintenanceInventory.style.display=maintenanceHub?'none':'';}
    if(maintenanceHub)maintenanceHub.textContent='Maintenance';
    if(hallHub)hallHub.textContent='Hall';
    if(transportationHub)transportationHub.textContent='Transportation';

    [profile,officeHub,kitchenHub||inventory,buildingAccessHub,hvacHub,dwSpectrumHub,maintenanceHub||maintenanceInventory,hallHub,transportationHub,needs,queues,receiving,vendors,nav.querySelector('.tab[data-tab="purchaseorders"]'),nav.querySelector('.tab[data-tab="maSalesHub"]'),nav.querySelector('.tab[data-tab="systemAdministration"]')].filter(Boolean).forEach(btn=>nav.appendChild(btn));

    const wanted=new Set(['profile','inventory','maintenanceInventory','needs','queues','receiving','vendors','purchaseorders','maSalesHub','kitchenHub','maintenanceHub','hallHub','transportationHub','buildingAccessHub','hvacHub','dwSpectrumHub','officeHub','systemAdministration']);
    nav.querySelectorAll('.tab').forEach(btn=>{
      if(btn.id==='kitchenMainTab'||btn.id==='buildingAccessMainTab'||btn.id==='officeMainTab'||btn.id==='maintenanceMainTab'||btn.id==='hallMainTab'||btn.id==='transportationMainTab')return;
      if(!wanted.has(btn.dataset.tab)) btn.style.display='none';
    });
  }

  let landed=false;
  function landOnProfile(){arrangeHome();const app=document.querySelector('#app');const profile=document.querySelector('nav .tab[data-tab="profile"]');if(!app||app.hidden||!profile||landed)return;landed=true;profile.click();}
  function init(){arrangeHome();setTimeout(arrangeHome,300);setTimeout(arrangeHome,900);setTimeout(arrangeHome,1600);const app=document.querySelector('#app');if(app){new MutationObserver(()=>{if(app.hidden){landed=false;return;}setTimeout(landOnProfile,50);}).observe(app,{attributes:true,attributeFilter:['hidden']});}setTimeout(landOnProfile,500);setTimeout(landOnProfile,1200);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();