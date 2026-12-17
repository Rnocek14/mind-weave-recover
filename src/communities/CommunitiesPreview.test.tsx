import {describe,it,expect,vi} from 'vitest';
import {render,screen} from '@testing-library/react';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import {enabled} from './previewFlag';
import {AdminProtectedRoute} from '@/components/AdminProtectedRoute';
import CommunitiesPreview from './CommunitiesPreview';
const state=vi.hoisted(()=>({user:{id:'staff'} as {id:string}|null, isAdmin:false}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:state.user,loading:false})}));
vi.mock('@/hooks/useUserPermissions',()=>({useUserPermissions:()=>({isAdmin:state.isAdmin,isLoading:false})}));
function show(){
 render(<MemoryRouter initialEntries={['/admin/communities']}><Routes>
 <Route path="/admin/communities" element={<AdminProtectedRoute><CommunitiesPreview/></AdminProtectedRoute>}/>
 <Route path="/dashboard" element={<p>Home</p>}/><Route path="/auth" element={<p>Sign in</p>}/>
 </Routes></MemoryRouter>);
}
describe('Communities preview',()=>{
 it('requires explicit local opt-in',()=>{
   expect(enabled(false,'true')).toBe(false);
   expect(enabled(true)).toBe(false);
   expect(enabled(true,'false')).toBe(false);
   expect(enabled(true,'true')).toBe(true);
 });
 it('redirects signed-out users',()=>{state.user=null;show();expect(screen.getByText('Sign in')).toBeVisible()});
 it('keeps non-admin staff outside the platform preview',()=>{state.user={id:'staff'};state.isAdmin=false;show();expect(screen.getByText('Home')).toBeVisible()});
 it('never shares the app origin with the preview',()=>{
  state.user={id:'admin'};state.isAdmin=true;show();
  const frame=screen.queryByTitle('Communities staff and tablet preview');
  if(frame){expect(frame.getAttribute('sandbox')).toBe('allow-scripts');expect(frame.getAttribute('allow')).toContain("microphone 'none'")}
  else expect(screen.getByText(/Build the local/)).toBeVisible();
 });
});
