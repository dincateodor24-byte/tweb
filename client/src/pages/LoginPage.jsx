import {useState} from 'react';
import {api} from '../api.js';

export default function LoginPage({onLogin}) {
    const [email,setEmail] = useState('');
    const [password,setPassword] = useState('');
    const [error, setError] = useState(null);
    const [sending, setSending] = useState(false);

    async function handleSubmit(event){
        event.preventDefault(); //sa nu se dea refresh la pagina 
        setError(null);
        setSending(true);
        try{
            const data = await api('/auth/login',
                {method: 'POST', body: { email,password}});
            onLogin(data.user);
        }catch(err){
            setError(err.message);
            setSending(false);
        }
    }

    return ( 
        <form className="form" onSubmit={handleSubmit}>
                <h2>Autentificare</h2>

                <label>
                    Email
                    <input type="email" 
                        autoComplete="username" required value={email}
                            onChange={(e)=>setEmail(e.target.value)} />
                </label>

                <label>
                    Parola
                    <input type="password"
                        autoComplete= "current-password" required value={password}
                        onChange={(e)=> setPassword(e.target.value)}/>
                </label>

                {error && <p className="error" role="alert">{error}</p>}

                <button type="submit" disabled= {sending}>
                    {sending ? 'Se verifica...' : 'Intra in cont'}
                </button>
        </form>
    );
}