// No fetch interception, persistent quotes or subscriptions.
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const {market,tool}=event.notification.data||{};
  if(!['sa','us'].includes(market)||!['health','alerts'].includes(tool))return;
  event.waitUntil(self.clients.openWindow(new URL(market+'/index.html?tool='+tool,self.registration.scope).href));
});
