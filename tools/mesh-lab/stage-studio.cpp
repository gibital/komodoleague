// Both surfaces are already deformed in 3D. Rasterize independently to
// sample each original UV atlas at its own deformed surface coordinates.
#define STAGE_STUDIO
#include "studio.cpp"
struct Rig{vector<Vertex> v;vector<unsigned> ix;vector<unsigned char> atlas[4];};
int main(int argc,char** argv){
 if(argc!=3)return 2;
 int w=atoi(argv[1]),h=atoi(argv[2]);if(w<64||w>4096||h<64||h>4096)return 2;
 Rig rigs[3];
 for(auto& r:rigs){
  unsigned counts[2];if(fread(counts,4,2,stdin)!=2||counts[0]>1000000||counts[1]>3000000||counts[1]%3)return 3;
  r.v.resize(counts[0]);r.ix.resize(counts[1]);
  if(fread(r.ix.data(),4,r.ix.size(),stdin)!=r.ix.size())return 4;
  for(auto i:r.ix)if(i>=r.v.size())return 4;
  for(int i=0;i<4;i++){auto& a=r.atlas[i];int side=i==3?256:N;a.resize(4*side*side);if(fread(a.data(),1,a.size(),stdin)!=a.size())return 5;}
 }
 vector<V> rgb[2];vector<float> z[2];vector<unsigned char> out(w*h*3);
 for(int j=0;j<2;j++){rgb[j].resize(w*h);z[j].resize(w*h);}
 Frame f;
 while(fread(&f,sizeof(Frame),1,stdin)==1){
  float blend;unsigned layers;
  if(fread(&blend,4,1,stdin)!=1||fread(&layers,4,1,stdin)!=1||layers<1||layers>2)return 6;
  Cam cam({f.x,f.y,f.z},{sinf(f.yaw)*cosf(f.pitch),sinf(f.pitch),cosf(f.yaw)*cosf(f.pitch)},f.distance,w*1.54f,w,h);
  for(int j=0;j<layers;j++){
   unsigned id;if(fread(&id,4,1,stdin)!=1||id>=3)return 6;
   Rig& r=rigs[id];
   auto exchange=[&](){vertices.swap(r.v);indices.swap(r.ix);for(int a=0;a<4;a++)tex[a].swap(r.atlas[a]);};
   exchange();
   if(fread(vertices.data(),sizeof(Vertex),vertices.size(),stdin)!=vertices.size())return 6;
   render(sun,shadow,nullptr);render(cam,z[j],&rgb[j]);
   exchange();
  }
  for(int y=0;y<h;y++)for(int x=0;x<w;x++){
   int k=y*w+x;
   V col;
   if(layers==1)col=z[0][k]>1e5f?ground(cam,x,y,f.travel):rgb[0][k];
   else if(z[0][k]<1e5f&&z[1][k]<1e5f)col=mix(rgb[0][k],rgb[1][k],blend);
   else{
    // Interpolate the contour by signed distance where the two tessellations
    // disagree. Never switch the entire silhouette at the half-way point.
    const int inside=z[0][k]<1e5f?0:z[1][k]<1e5f?1:-1;
    if(inside<0)col=ground(cam,x,y,f.travel);
    else{
     auto distance=[&](int layer,bool findBody){
      for(int r=1;r<=16;r++)for(int a=-r;a<=r;a++)for(int edge=0;edge<4;edge++){
       int dx=edge<2?a:edge==2?-r:r,dy=edge<2?(edge?-r:r):a;
       if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
       if((z[layer][k+dx+w*dy]<1e5f)==findBody)return r-.5f;
      }
      return 16.f;
     };
     float t=inside?1-blend:blend;
     float cover=sat(.5f+(1-t)*distance(inside,false)-t*distance(1-inside,true));
     col=mix(ground(cam,x,y,f.travel),rgb[inside][k],cover);
    }
   }
   float a=x/float(w)-.5f,b=y/float(h)-.5f;
   col=col*(1-.63f*(a*a+b*b));
   out[k*3]=255*sat(col.x);out[k*3+1]=255*sat(col.y);out[k*3+2]=255*sat(col.z);
  }
  if(fwrite(out.data(),1,out.size(),stdout)!=out.size())return 7;
 }
}
