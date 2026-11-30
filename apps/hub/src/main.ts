import { Component, OnInit } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { HttpClient, provideHttpClient } from '@angular/common/http';

type AppRecord = {id:string; name:string; profile:string};
@Component({selector:'ls-root',imports:[FormsModule],template:`
<header>lime street. <small>Platform / Development</small></header>
<main><p class="eyebrow">APPLICATION CATALOGUE</p><h1>Your digital workspace</h1>
<p>Build, discover and register independent applications.</p>
<p role="status">{{status}}</p>
<section class="grid">@for (app of apps; track app.id) {
<article><small>{{app.profile}}</small><h2>{{app.name}}</h2><p>{{app.id}}</p></article>
}</section>
<section><h2>Register an application</h2><form (ngSubmit)="create()">
<label>Name <input name="name" [(ngModel)]="name" required maxlength="120"></label>
<label>Application ID <input name="id" [(ngModel)]="id" required pattern="[a-z0-9][a-z0-9-]{0,62}"></label>
<label>Profile <select name="profile" [(ngModel)]="profile"><option value="experience">Experience</option><option value="business">Business</option><option value="intelligent">Intelligent</option></select></label>
<button type="submit">Register</button></form></section>
<p class="notice">Local prototype — registry resets when API restarts. No authentication or deployment yet.</p></main>`})
class Hub implements OnInit {
 apps: AppRecord[]=[]; name=''; id=''; profile='experience'; status='';
 constructor(private http: HttpClient){}
 ngOnInit(){this.load();}
 load(){this.http.get<AppRecord[]>('/api/v1/apps').subscribe({next:a=>{this.apps=a;},error:()=>{this.status='Cannot reach local API.';}});}
 create(){this.http.post<AppRecord>('/api/v1/apps',{id:this.id,name:this.name,profile:this.profile}).subscribe({next:()=>{this.status='Registered locally.';this.name='';this.id='';this.load();},error:()=>{this.status='Registration failed. Check ID and name.';}});}
}
void bootstrapApplication(Hub,{providers:[provideHttpClient()]});
