// RouteWise frontend prototype. Real map routing uses public demo endpoints.
// The sample graph below is only for explaining BFS, DFS and Dijkstra in a viva.
var map = L.map('map', {dragging:true, scrollWheelZoom:true, doubleClickZoom:true, touchZoom:true, boxZoom:true, keyboard:true, zoomControl:true}).setView([26.1445, 91.7520], 13);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors' }).addTo(map);

var startPoint = null, endPoint = null, routeLayer = null, startMarker = null, endMarker = null;
var reportMarkers = [], reportImageData = '', currentRouteData = null, activeTrip = null;
var selectionMode = '', mapLayers = { route: true, start: true, end: true, reports: true };
var reports = [];
var trips = JSON.parse(localStorage.getItem('rwTrips') || '[]');

var graphNodes = [
  {id:'A',name:'Start',x:55,y:125},{id:'B',name:'Market',x:175,y:55},{id:'C',name:'College',x:175,y:205},
  {id:'D',name:'Hospital',x:330,y:55},{id:'E',name:'Station',x:330,y:205},{id:'F',name:'Park',x:535,y:125}
];
var graphEdges = [{a:'A',b:'B',w:5},{a:'A',b:'C',w:4},{a:'B',b:'C',w:3},{a:'B',b:'D',w:4},{a:'C',b:'E',w:7},{a:'D',b:'E',w:2},{a:'D',b:'F',w:6},{a:'E',b:'F',w:3}];

function setMessage(id, text) { document.getElementById(id).textContent = text; }
function formatPoint(point) { return point ? point.name : 'Not selected'; }
function updateMarkers() {
  if (startMarker) map.removeLayer(startMarker);
  if (endMarker) map.removeLayer(endMarker);
  if (startPoint && mapLayers.start) startMarker = L.marker([startPoint.lat,startPoint.lng]).addTo(map).bindPopup('Starting point: ' + startPoint.name);
  else startMarker = null;
  if (endPoint && mapLayers.end) endMarker = L.marker([endPoint.lat,endPoint.lng]).addTo(map).bindPopup('Destination: ' + endPoint.name);
  else endMarker = null;
  document.getElementById('startStatus').textContent = formatPoint(startPoint);
  document.getElementById('endStatus').textContent = formatPoint(endPoint);
}
function refreshReportMarkers() {
  reportMarkers.forEach(function(marker){ map.removeLayer(marker); }); reportMarkers = [];
  if (!mapLayers.reports) return;
  reports.forEach(function(report){
    var color = report.type === 'Accident' || report.type === 'Road Closure' ? '#cf4148' : report.type === 'Flooding' ? '#318bd1' : report.type === 'Road Construction' || report.type === 'Road Repair' ? '#e59a38' : '#d9a52d';
    var marker = L.circleMarker([report.lat,report.lng],{radius:8,color:color,fillColor:color,fillOpacity:.85}).addTo(map);
    marker.bindPopup('<b>'+escapeHtml(report.type)+'</b><br>'+escapeHtml(report.description)+'<br>Status: Pending verification'); reportMarkers.push(marker);
  });
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function geocode(query, callback) {
  if (!query.trim()) { alert('Enter an address or place name first.'); return; }
  setMessage('routeMessage','Searching for the location…');
  fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='+encodeURIComponent(query))
    .then(function(response){ if(!response.ok) throw new Error('Search service unavailable'); return response.json(); })
    .then(function(results){ if(!results.length) throw new Error('No matching place found. Try a more complete address.'); callback({lat:Number(results[0].lat),lng:Number(results[0].lon),name:results[0].display_name}); map.setView([Number(results[0].lat),Number(results[0].lon)],15); })
    .catch(function(error){ setMessage('routeMessage',error.message+' Check your internet connection and try again.'); });
}
function choosePoint(which, point) {
  if(which==='start') startPoint=point; else endPoint=point;
  document.getElementById(which==='start'?'startSearch':'endSearch').value=point.name;
  updateMarkers();
}
document.getElementById('searchStart').addEventListener('click',function(){geocode(document.getElementById('startSearch').value,function(p){choosePoint('start',p);});});
document.getElementById('searchEnd').addEventListener('click',function(){geocode(document.getElementById('endSearch').value,function(p){choosePoint('end',p);});});
document.getElementById('startSearch').addEventListener('keydown',function(e){if(e.key==='Enter')document.getElementById('searchStart').click();});
document.getElementById('endSearch').addEventListener('keydown',function(e){if(e.key==='Enter')document.getElementById('searchEnd').click();});
document.getElementById('pickStart').addEventListener('click',function(){selectionMode='start';setMessage('mapMode','Click the map to choose your starting point.');});
document.getElementById('pickEnd').addEventListener('click',function(){selectionMode='end';setMessage('mapMode','Click the map to choose your destination.');});
document.getElementById('pickReport').addEventListener('click',function(){selectionMode='report';setMessage('mapMode','Click the map to set the road report location.');});
map.on('click',function(event){
  var point={lat:event.latlng.lat,lng:event.latlng.lng,name:event.latlng.lat.toFixed(5)+', '+event.latlng.lng.toFixed(5)};
  if(selectionMode==='start'||selectionMode==='end'){choosePoint(selectionMode,point);setMessage('mapMode',(selectionMode==='start'?'Starting point':'Destination')+' selected.');}
  else if(selectionMode==='report'){document.getElementById('reportLocation').value=point.name;document.getElementById('reportLocation').dataset.lat=point.lat;document.getElementById('reportLocation').dataset.lng=point.lng;setMessage('mapMode','Report location selected.');}
  selectionMode='';
});
function clearRouteOnly(){if(routeLayer){map.removeLayer(routeLayer);routeLayer=null;}currentRouteData=null;document.getElementById('routeInfo').hidden=true;document.getElementById('startTrip').disabled=true;}
document.getElementById('findRoute').addEventListener('click',function(){
  if(!startPoint||!endPoint){setMessage('routeMessage','Please select both a starting point and destination.');return;}
  if(startPoint.lat===endPoint.lat&&startPoint.lng===endPoint.lng){setMessage('routeMessage','Choose two different locations.');return;}
  setMessage('routeMessage','Calculating a route…');
  var url='https://router.project-osrm.org/route/v1/driving/'+startPoint.lng+','+startPoint.lat+';'+endPoint.lng+','+endPoint.lat+'?overview=full&geometries=geojson&steps=false';
  fetch(url).then(function(r){if(!r.ok)throw new Error('Routing service unavailable');return r.json();}).then(function(data){
    if(data.code!=='Ok'||!data.routes||!data.routes.length)throw new Error('No driving route found between these locations.');
    var route=data.routes[0],coords=route.geometry.coordinates.map(function(c){return [c[1],c[0]];});
    clearRouteOnly();routeLayer=L.polyline(coords,{color:'#268bd2',weight:6,opacity:.9}).addTo(map);if(!mapLayers.route)map.removeLayer(routeLayer);
    map.fitBounds(routeLayer.getBounds(),{padding:[35,35]});
    currentRouteData={distance:route.distance/1000,duration:route.duration/60,coordinates:coords};
    document.getElementById('routeInfo').innerHTML='<div><strong>Distance:</strong> '+(route.distance/1000).toFixed(2)+' km</div><div><strong>Estimated time:</strong> '+Math.round(route.duration/60)+' min</div><div><strong>Route:</strong> Driving route from the routing service</div>';
    document.getElementById('routeInfo').hidden=false;document.getElementById('startTrip').disabled=!!activeTrip;
    setMessage('routeMessage','Route found. This estimate is supplied by the routing service and may not include live traffic.');
  }).catch(function(error){clearRouteOnly();setMessage('routeMessage',error.message+' The sample graph below is only an academic demonstration.');});
});
document.getElementById('clearPath').addEventListener('click',function(){if(activeTrip&&!confirm('A trip is active. Clear only the displayed route? The trip record will remain active.'))return;clearRouteOnly();setMessage('routeMessage','Route cleared. Your selected locations and saved history are unchanged.');});
document.getElementById('startTrip').addEventListener('click',function(){if(!currentRouteData||activeTrip)return;activeTrip={startName:startPoint.name,endName:endPoint.name,distance:currentRouteData.distance,duration:currentRouteData.duration,startedAt:new Date().toISOString()};this.disabled=true;document.getElementById('endTrip').disabled=false;setMessage('tripMessage','Trip started. End the trip when your journey is complete.');});
document.getElementById('endTrip').addEventListener('click',function(){if(!activeTrip)return;activeTrip.endedAt=new Date().toISOString();trips.unshift(activeTrip);localStorage.setItem('rwTrips',JSON.stringify(trips));activeTrip=null;document.getElementById('endTrip').disabled=true;document.getElementById('startTrip').disabled=!currentRouteData;setMessage('tripMessage','Trip completed and saved in this browser.');renderTrips();});

// Image upload: preview only until the user submits the report.
document.getElementById('reportImage').addEventListener('change',function(){
  var file=this.files[0];reportImageData='';document.getElementById('imagePreviewWrap').hidden=true;
  if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)){alert('Please choose a JPG, PNG or WEBP image.');this.value='';return;}
  if(file.size>3*1024*1024){alert('Image must be 3 MB or smaller.');this.value='';return;}
  var reader=new FileReader();reader.onload=function(){reportImageData=reader.result;document.getElementById('imagePreview').src=reader.result;document.getElementById('imagePreviewWrap').hidden=false;};reader.readAsDataURL(file);
});
document.getElementById('removeImage').addEventListener('click',function(){reportImageData='';document.getElementById('reportImage').value='';document.getElementById('imagePreview').src='';document.getElementById('imagePreviewWrap').hidden=true;});
document.getElementById('reportForm').addEventListener('submit', async function(event) {
    event.preventDefault();

    var locationInput = document.getElementById('reportLocation');

    if (!locationInput.dataset.lat || !locationInput.dataset.lng) {
        alert('Choose the report location on the map first.');
        return;
    }

    var imageFile = document.getElementById('reportImage').files[0];

    if (!imageFile) {
        alert('Please upload a supporting image.');
        return;
    }

    var formData = new FormData();

    formData.append('issue_type', document.getElementById('reportType').value);
    formData.append('description', document.getElementById('reportDescription').value);
    formData.append('latitude', locationInput.dataset.lat);
    formData.append('longitude', locationInput.dataset.lng);
    formData.append('image', imageFile);

    try {
        var response = await fetch('api/submit_report.php', {
            method: 'POST',
            body: formData
        });

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Report submission failed.');
        }

        alert('Report submitted successfully!');

        this.reset();

        locationInput.value = '';
        delete locationInput.dataset.lat;
        delete locationInput.dataset.lng;

        reportImageData = '';
        document.getElementById('imagePreview').src = '';
        document.getElementById('imagePreviewWrap').hidden = true;

        await loadReports();

        setMessage('mapMode', 'Report submitted and marked as pending verification.');

    } catch (error) {
        alert(error.message);
        console.error('Report submission error:', error);
    }
});
async function loadReports() {
    try {
        var response = await fetch('api/get_reports.php');

        if (!response.ok) {
            throw new Error('Unable to retrieve reports.');
        }

        var result = await response.json();

        if (!result.success) {
            throw new Error(result.message || 'Failed to load reports.');
        }

        reports = result.reports.map(function(row) {
            return {
                id: Number(row.id),
                type: row.issue_type,
                description: row.description,
                lat: Number(row.latitude),
                lng: Number(row.longitude),
                image: row.image_path,
                status: row.status,
                createdAt: row.created_at
            };
        });

        renderReports();
        refreshReportMarkers();

        console.log('Reports loaded successfully:', reports);

    } catch (error) {
        console.error('Report loading error:', error);
        setMessage('mapMode', 'Unable to load community reports.');
    }
}
function renderReports(){var list=document.getElementById('reportsList');document.getElementById('reportCount').textContent=reports.length+' report'+(reports.length===1?'':'s');if(!reports.length){list.innerHTML='<p class="empty-state">No reports submitted yet.</p>';return;}list.innerHTML='';reports.forEach(function(r){var card=document.createElement('article');card.className='report-item';var img=document.createElement('img');img.className='report-thumb';img.src=r.image;img.alt='Uploaded road report';var body=document.createElement('div');var title=document.createElement('strong');title.textContent=r.type;var desc=document.createElement('p');desc.className='muted';desc.textContent=r.description;var status=document.createElement('span');status.className='status';status.textContent=r.status;var date=document.createElement('p');date.className='muted small';date.textContent=new Date(r.createdAt).toLocaleString();body.appendChild(title);body.appendChild(desc);body.appendChild(status);body.appendChild(date);card.appendChild(img);card.appendChild(body);list.appendChild(card);});}
function renderTrips(){var list=document.getElementById('travelHistory');if(!trips.length){list.className='empty-state';list.textContent='Completed trips will appear here.';return;}list.className='';list.innerHTML='';trips.forEach(function(t){var item=document.createElement('div');item.className='history-item';item.innerHTML='<strong>'+escapeHtml(t.startName)+'</strong> → <strong>'+escapeHtml(t.endName)+'</strong><br>'+t.distance.toFixed(2)+' km · about '+Math.round(t.duration)+' min<br><span class="muted">'+new Date(t.startedAt).toLocaleString()+'</span>';list.appendChild(item);});}
document.getElementById('clearTravelHistory').addEventListener('click',function(){if(!confirm('Delete completed travel history only? Community reports will remain.'))return;trips=[];localStorage.removeItem('rwTrips');renderTrips();});

document.getElementById('layersButton').addEventListener('click',function(){var menu=document.getElementById('layersMenu');menu.hidden=!menu.hidden;});
[['showRoute','route'],['showStart','start'],['showEnd','end'],['showReports','reports']].forEach(function(pair){document.getElementById(pair[0]).addEventListener('change',function(){mapLayers[pair[1]]=this.checked;if(pair[1]==='route'&&routeLayer){if(this.checked)routeLayer.addTo(map);else map.removeLayer(routeLayer);}if(pair[1]==='start'||pair[1]==='end')updateMarkers();if(pair[1]==='reports')refreshReportMarkers();});});
document.getElementById('resetMap').addEventListener('click',function(){map.setView([26.1445,91.7520],13);});
document.getElementById('toggleGraph').addEventListener('click',function(){var details=document.getElementById('graphDetails');var willShow=details.hidden;details.hidden=!willShow;this.textContent=willShow?'Hide road graph':'Show road graph';this.setAttribute('aria-expanded',String(willShow));if(willShow)drawGraph();});

function graphNode(id){return graphNodes.find(function(n){return n.id===id;});}
function drawGraph(path){var svg=document.getElementById('graphView'),html='';graphEdges.forEach(function(e){var a=graphNode(e.a),b=graphNode(e.b),active=false;if(path)for(var i=0;i<path.length-1;i++)if((path[i]===e.a&&path[i+1]===e.b)||(path[i]===e.b&&path[i+1]===e.a))active=true;html+='<line class="graph-edge '+(active?'active':'')+'" x1="'+a.x+'" y1="'+a.y+'" x2="'+b.x+'" y2="'+b.y+'"/><text class="graph-weight" x="'+((a.x+b.x)/2)+'" y="'+((a.y+b.y)/2-8)+'">'+e.w+'</text>';});graphNodes.forEach(function(n){html+='<circle class="graph-node" cx="'+n.x+'" cy="'+n.y+'" r="15"/><text class="graph-label" x="'+n.x+'" y="'+(n.y+34)+'">'+n.name+'</text>';});svg.innerHTML=html;}
function graphSearch(type){var start='A',end='F',queue=['A'],visited=[],previous={},distance={A:0};while(queue.length){var current=type==='dfs'?queue.pop():queue.shift();if(visited.indexOf(current)!==-1)continue;visited.push(current);if(current===end)break;var neighbours=[];graphEdges.forEach(function(e){if(e.a===current)neighbours.push({id:e.b,w:e.w});if(e.b===current)neighbours.push({id:e.a,w:e.w});});if(type==='dfs')neighbours.reverse();neighbours.forEach(function(n){if(visited.indexOf(n.id)===-1&&queue.indexOf(n.id)===-1){previous[n.id]=current;distance[n.id]=(distance[current]||0)+n.w;queue.push(n.id);}});}var path=[],step=end;if(!visited.includes(end))return null;while(step){path.unshift(step);if(step===start)break;step=previous[step];}return {path:path,visited:visited,distance:distance[end]};}
function dijkstraDemo(){var dist={A:0},prev={},remaining=graphNodes.map(function(n){return n.id;}),done=[];graphNodes.forEach(function(n){dist[n.id]=n.id==='A'?0:Infinity;});while(remaining.length){remaining.sort(function(a,b){return dist[a]-dist[b];});var u=remaining.shift();if(dist[u]===Infinity)break;done.push(u);if(u==='F')break;graphEdges.forEach(function(e){var v=e.a===u?e.b:(e.b===u?e.a:null);if(v&&remaining.includes(v)&&dist[u]+e.w<dist[v]){dist[v]=dist[u]+e.w;prev[v]=u;}});}var path=[],s='F';while(s){path.unshift(s);if(s==='A')break;s=prev[s];}return {path:path,distance:dist.F,visited:done};}
document.getElementById('runAlgorithm').addEventListener('click',function(){var type=document.getElementById('algorithmSelect').value,result=type==='dijkstra'?dijkstraDemo():graphSearch(type);if(!result){setMessage('algorithmMessage','No path found in the sample graph.');return;}drawGraph(result.path);setMessage('algorithmMessage',type.toUpperCase()+' visited nodes: '+result.visited.join(' → ')+'. Path: '+result.path.join(' → ')+'. '+(type==='dijkstra'?'Total sample weight: '+result.distance+'.':'This search does not guarantee the lowest total weight.'));});

drawGraph();
updateMarkers();
renderReports();
renderTrips();
loadReports();