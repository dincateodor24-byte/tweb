//toate cererile trimise catre server vor trece prin functia asta
export async function api(path, {method = 'GET', body}={}){
    const res = await fetch(`/api${path}`, {method, 
        headers: body ?{'Content-Type': 'application/json'} : undefined, 
                body: body ? JSON.stringify(body) : undefined,
    });

    //204 inseamna ca merge dar folderul nu trimite niciun continut ( ex: logout)
    if(res.status === 204) return null;

    const data = await res.json().catch(() => null);

    if(!res.ok){
        const error = new Error(data?.error?.message ??
                'Serverul nu raspunde. Incearca din nou.');
        error.status = res.status;
        throw error;
    }
    return data;

    //Fetch nu da eroare singur cand serverul raspunde 401/404. Verificxam res.ok si aruncam eroarea
}