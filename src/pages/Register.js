const register = async ()=>{
  const {username,password,displayName}=form;
  if (!username.trim()||!password||!displayName.trim()) { 
    toast.error("Please fill all fields"); 
    return; 
  }
  
  setLoading(true);
  
  try {
    // Create auth user directly without checking username first
    const email = `${username.trim().toLowerCase()}@veil.app`;
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    
    console.log("Auth success:", cred.user.uid);
    
    // Try to write to Firestore with default role 'user'
    await setDoc(doc(db, "users", cred.user.uid), {
      uid: cred.user.uid,
      displayName: displayName.trim(),
      username: username.trim().toLowerCase(),
      email: email,
      role: 'user', // Default role for all new users
      createdAt: new Date()
    });
    
    console.log("Firestore success");
    toast.success("Account created!");
    nav("/home");
    
  } catch (err) {
    console.error("Error:", err);
    console.error("Code:", err.code);
    console.error("Message:", err.message);
    toast.error(err.message);
    setLoading(false);
  }
};