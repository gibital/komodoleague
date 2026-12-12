// Headless software renderer for 2K Meshy maps. Vertex stream is skinned by
// the same Three.js skeleton and procedural controller as the native review.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>
using namespace std;
struct V{
 float x,y,z;
 V operator+(V b)const{return {x+b.x,y+b.y,z+b.z};}
 V operator-(V b)const{return {x-b.x,y-b.y,z-b.z};}
 V operator*(float s)const{return {x*s,y*s,z*s};}
 V operator*(V b)const{return {x*b.x,y*b.y,z*b.z};}
 float dot(V b)const{return x*b.x+y*b.y+z*b.z;}
 V cross(V b)const{return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}
 V unit()const{return *this*(1.f/sqrtf(max(1e-16f,dot(*this))));}
};
float sat(float x){return max(0.f,min(1.f,x));}
V mix(V a,V b,float t){return a+(b-a)*t;}
struct Vertex{V pos,n,t;float sign,u,v;V pigment;};
struct Frame{float yaw,pitch,distance,x,y,z,travel;};
struct Cam{V eye,right,up,dir;float fx;int w,h;bool ortho;
 Cam(V center,V from,float dist,float focal,int width,int height,bool o=false):fx(focal),w(width),h(height),ortho(o){
  dir=from.unit();eye=center+dir*dist;
  right=V{0,1,0}.cross(dir).unit();up=dir.cross(right);
 }
 V project(V p)const{
  V rel=p-eye;float depth=-rel.dot(dir),k=ortho?fx:fx/depth;
  return {w*.5f+k*rel.dot(right),h*.5f-k*rel.dot(up),depth};
 }
};
const int N=2048,S=1536;
vector<unsigned char> tex[4];
vector<Vertex> vertices;
vector<unsigned> indices;
vector<float> shadow(S*S);
V lookup(int map,int x,int y){
 const int size=map==3?256:N;
 int i=4*((y&(size-1))*size+(x&(size-1)));const unsigned char* p=&tex[map][i];
 return V{float(p[0]),float(p[1]),float(p[2])}*(1.f/255);
}
V sampleMap(int map,float u,float v){
 const int size=map==3?256:N;
 float x=u*size-.5f,y=v*size-.5f;int a=floorf(x),b=floorf(y);
 return mix(mix(lookup(map,a,b),lookup(map,a+1,b),x-a),mix(lookup(map,a,b+1),lookup(map,a+1,b+1),x-a),y-b);
}
V key=V{.55f,1,.6f}.unit(),rim=V{-.35f,.43f,-1}.unit();
Cam sun({0,.3,0},key,4,S/3.f,S,S,true);
float occlusion(V p,int radius,float bias){
 V q=sun.project(p);
 int x=int(q.x+.5f),y=int(q.y+.5f);
 if(x<radius||x>=S-radius||y<radius||y>=S-radius)return 1;
 float count=0;
 for(int a=-radius;a<=radius;a++)for(int b=-radius;b<=radius;b++)
  count+=shadow[(y+b)*S+x+a]+bias>q.z;
 return count/((2*radius+1)*(2*radius+1));
}
float hash2(int x,int y){
 unsigned h=unsigned(x)*132821u+unsigned(y)*87456293u;
 h=(h^(h>>13))*0x45d9f3bu;h^=h>>16;return (h&65535)/65535.f;
}
float noise(float x,float y){
 int i=floorf(x),j=floorf(y);x-=i;y-=j;x=x*x*(3-2*x);y=y*y*(3-2*y);
 return (1-y)*((1-x)*hash2(i,j)+x*hash2(i+1,j))+y*((1-x)*hash2(i,j+1)+x*hash2(i+1,j+1));
}
V ground(const Cam& cam,float x,float y,float travel){
 V ray=cam.right*((x-cam.w*.5f)/cam.fx)+cam.up*((cam.h*.5f-y)/cam.fx)-cam.dir;
 float t=ray.y<-.0001f?-cam.eye.y/ray.y:1000;
 V p=cam.eye+ray*t;
 float haze=.35f+.33f*noise(x*.002f,y*.003f)+.32f*noise(x*.008f,y*.002f);
 V mist=mix({.031f,.065f,.078f},{.16f,.267f,.252f},haze*sat(1.25f-y/cam.h));
 if(t>cam.eye.dot(cam.dir)+5)return mist;
 float rad=p.x*p.x+p.z*p.z;
 float falloff=1.f/(1+.44f*rad);
 float px=p.x+travel,py=p.z;
 float rough=.46f*noise(px*3,py*3)+.29f*noise(px*25,py*25)+.15f*noise(px*92,py*92)+.1f*noise(px*300,py*300);
 float ao=1-.57f*expf(-3*(p.x-.35f)*(p.x-.35f)-10*p.z*p.z);
 float f=rad<3.6f?occlusion(p,3,.006f):1;
 V rock=mix({.057f,.089f,.097f},{.208f,.211f,.179f},rough);
 rock=rock*((.58f+.68f*falloff)*(.47f+.53f*f)*ao);
 return mix(rock,mist,sat((t-cam.eye.dot(cam.dir)-.2f)/4.8f));
}
V shade(V p,V n,V tangent,float sign,float u,float v,V pigment,const Cam& cam){
 V base=sampleMap(0,u,v),map=sampleMap(1,u,v)*2.f-V{1,1,1};
 V material=sampleMap(2,u,v);
 if(sign<=1.5f)base=base*V{sqrtf(pigment.x),sqrtf(pigment.y),sqrtf(pigment.z)};
 if(sign>1.5f){
  base={sqrtf(max(0.f,tangent.x)),sqrtf(max(0.f,tangent.y)),sqrtf(max(0.f,tangent.z))};
  map={0,0,1};material.y=.48f;
  if(sign>2.5f){
   V pattern=sampleMap(3,u,v);
   base=base*V{sqrtf(pattern.x),sqrtf(pattern.y),sqrtf(pattern.z)};
   material.y=.39f;
  }
 }
 n=n.unit();tangent=(tangent-n*n.dot(tangent)).unit();
 V b=n.cross(tangent)*(sign<0?-1.f:1.f);
 n=(tangent*(.78f*map.x)+b*(.78f*map.y)+n*map.z).unit();
 V eye=(cam.eye-p).unit();
 if(n.dot(eye)<0)n=n*(-1.f);
 float lit=occlusion(p,1,.006f);
 float rough=max(.18f,material.y);
 float diffuse=max(0.f,n.dot(key))*lit;
 float cool=max(0.f,n.dot(rim));
 float fill=max(0.f,n.dot(V{.8f,.1f,-.5f}));
 float glossy=powf(sat(n.dot((key+eye).unit())),8+72*(1-rough))*lit;
 float edge=powf(1-sat(n.dot(eye)),3.f);
 float glow=powf(sat(n.dot((rim+eye).unit())),18.f);
 V light=V{.31f,.37f,.41f}*(1+.35f*n.y)+V{1.66f,1.42f,1.03f}*diffuse+V{.33f,.54f,.59f}*cool+V{.29f,.21f,.14f}*fill;
 V color=base*base*light+V{1,.79f,.58f}*(.075f*glossy)+V{.39f,.83f,.93f}*(.13f*glow+.48f*edge*cool);
 color=color*(.66f+.34f*sat(p.y*8));
 return {sqrtf(max(0.f,color.x)),sqrtf(max(0.f,color.y)),sqrtf(max(0.f,color.z))};
}
void render(const Cam& cam,vector<float>& z,vector<V>* rgb){
 vector<V> proj(vertices.size());
 fill(z.begin(),z.end(),1e6f);
 for(int i=0;i<vertices.size();i++)proj[i]=cam.project(vertices[i].pos);
 for(int k=0;k<indices.size();k+=3){
  unsigned a=indices[k],b=indices[k+1],c=indices[k+2];
  V p=proj[a],q=proj[b],r=proj[c],s=q-p,t=r-p;
  float area=s.x*t.y-s.y*t.x;
  if(fabsf(area)<1e-7f||min({p.z,q.z,r.z})<=0)continue;
  int left=max(0,int(ceilf(min({p.x,q.x,r.x})))),right=min(cam.w-1,int(max({p.x,q.x,r.x})));
  int top=max(0,int(ceilf(min({p.y,q.y,r.y})))),bottom=min(cam.h-1,int(max({p.y,q.y,r.y})));
  for(int y=top;y<=bottom;y++)for(int x=left;x<=right;x++){
   float j=((x-p.x)*t.y-(y-p.y)*t.x)/area,l=((y-p.y)*s.x-(x-p.x)*s.y)/area,i=1-j-l;
   if(min({i,j,l})<-.00001f)continue;
   float d;
   if(cam.ortho)d=i*p.z+j*q.z+l*r.z;
   else{i/=p.z;j/=q.z;l/=r.z;d=1/(i+j+l);i*=d;j*=d;l*=d;}
   int index=y*cam.w+x;
   if(z[index]<=d)continue;
   z[index]=d;
   if(!rgb)continue;
   auto& A=vertices[a];auto& B=vertices[b];auto& C=vertices[c];
   (*rgb)[index]=shade(A.pos*i+B.pos*j+C.pos*l,A.n*i+B.n*j+C.n*l,A.t*i+B.t*j+C.t*l,A.sign,A.u*i+B.u*j+C.u*l,A.v*i+B.v*j+C.v*l,A.pigment*i+B.pigment*j+C.pigment*l,cam);
  }
 }
}
#ifndef STAGE_STUDIO
int main(int argc,char** argv){
 if(argc!=3)return 2;
 int w=atoi(argv[1]),h=atoi(argv[2]);if(w<64||w>4096||h<64||h>4096)return 2;
 unsigned counts[2];if(fread(counts,4,2,stdin)!=2||counts[0]>1000000||counts[1]>3000000||counts[1]%3)return 3;
 vertices.resize(counts[0]);indices.resize(counts[1]);
 if(fread(indices.data(),4,indices.size(),stdin)!=indices.size())return 4;
 for(auto i:indices)if(i>=vertices.size())return 4;
 for(int i=0;i<4;i++){auto& image=tex[i];int size=i==3?256:N;image.resize(4*size*size);if(fread(image.data(),1,image.size(),stdin)!=image.size())return 5;}
 vector<V> rgb(w*h);vector<float> z(w*h);vector<unsigned char> out(w*h*3);
 Frame f;
 while(fread(&f,sizeof(Frame),1,stdin)==1){
  if(fread(vertices.data(),sizeof(Vertex),vertices.size(),stdin)!=vertices.size())return 6;
  Cam cam({f.x,f.y,f.z},{sinf(f.yaw)*cosf(f.pitch),sinf(f.pitch),cosf(f.yaw)*cosf(f.pitch)},f.distance,w*1.54f,w,h);
  render(sun,shadow,nullptr);
  render(cam,z,&rgb);
  for(int y=0;y<h;y++)for(int x=0;x<w;x++){
   int k=y*w+x;
   V col=z[k]>1e5f?ground(cam,x,y,f.travel):rgb[k];
   float a=x/float(w)-.5f,b=y/float(h)-.5f;
   col=col*(1-.63f*(a*a+b*b));
   out[k*3]=255*sat(col.x);out[k*3+1]=255*sat(col.y);out[k*3+2]=255*sat(col.z);
  }
  if(fwrite(out.data(),1,out.size(),stdout)!=out.size())return 7;
 }
}
#endif
