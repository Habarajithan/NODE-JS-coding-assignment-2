const express = require('express')
const app = express()

const {open} = require('sqlite')
const sqlite3 = require('sqlite3')

const path = require('path')
const dbPath = path.join(__dirname, 'twitterClone.db')

const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')

let db = null

const initializeDBServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server Running at http://localhost:3000/')
    })
  } catch (e) {
    console.log(`DB Error: ${e.message}`)
    process.exit(1)
  }
}

initializeDBServer()

app.use(express.json())

// 🔐 AUTH MIDDLEWARE
const authenticateToken = (request, response, next) => {
  const authHeader = request.headers['authorization']
  let jwtToken

  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }

  if (jwtToken === undefined) {
    response.status(401)
    response.send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'SECRET', (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payload.username
        next()
      }
    })
  }
}

// 🧠 FOLLOW CHECK MIDDLEWARE
const isUserFollowing = async (request, response, next) => {
  const {tweetId} = request.params
  const {username} = request

  const userQuery = `SELECT user_id FROM user WHERE username='${username}';`
  const user = await db.get(userQuery)

  const tweetQuery = `SELECT user_id FROM tweet WHERE tweet_id=${tweetId};`
  const tweet = await db.get(tweetQuery)

  const followerQuery = `
    SELECT * FROM follower 
    WHERE follower_user_id=${user.user_id} 
    AND following_user_id=${tweet.user_id};
  `
  const isFollowing = await db.get(followerQuery)

  if (isFollowing === undefined) {
    response.status(401)
    response.send('Invalid Request')
  } else {
    next()
  }
}

// 🧾 API-1 Register
app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body

  const checkUserQuery = `
    SELECT * FROM user WHERE username='${username}';
  `
  const dbUser = await db.get(checkUserQuery)

  if (dbUser !== undefined) {
    response.status(400)
    response.send('User already exists')
  } else {
    if (password.length < 6) {
      response.status(400)
      response.send('Password is too short')
    } else {
      const hashedPassword = await bcrypt.hash(password, 10)

      const createUserQuery = `
        INSERT INTO user (name, username, password, gender)
        VALUES ('${name}', '${username}', '${hashedPassword}', '${gender}');
      `
      await db.run(createUserQuery)

      response.send('User created successfully')
    }
  }
})

// 🔑 API-2 Login
app.post('/login/', async (request, response) => {
  const {username, password} = request.body

  const getUser = `SELECT * FROM user WHERE username='${username}';`
  const dbUser = await db.get(getUser)

  if (dbUser === undefined) {
    response.status(400).send('Invalid user')
  } else {
    const isPasswordMatched = await bcrypt.compare(password, dbUser.password)

    if (!isPasswordMatched) {
      response.status(400).send('Invalid password')
    } else {
      const payload = {username: username}
      const jwtToken = jwt.sign(payload, 'SECRET')
      response.send({jwtToken})
    }
  }
})

// 📰 API-3 Feed
app.get('/user/tweets/feed/', authenticateToken, async (request, response) => {
  const {username} = request

  const user = await db.get(
    `SELECT user_id FROM user WHERE username='${username}';`,
  )

  const query = `
    SELECT user.username, tweet.tweet, tweet.date_time AS dateTime
    FROM follower
    INNER JOIN tweet ON follower.following_user_id = tweet.user_id
    INNER JOIN user ON tweet.user_id = user.user_id
    WHERE follower.follower_user_id = ${user.user_id}
    ORDER BY dateTime DESC
    LIMIT 4;
  `

  const data = await db.all(query)
  response.send(data)
})

// 👥 API-4 Following
app.get('/user/following/', authenticateToken, async (request, response) => {
  const {username} = request

  const user = await db.get(
    `SELECT user_id FROM user WHERE username='${username}';`,
  )

  const query = `
    SELECT user.name
    FROM follower
    INNER JOIN user ON follower.following_user_id = user.user_id
    WHERE follower.follower_user_id = ${user.user_id};
  `

  const data = await db.all(query)
  response.send(data)
})

// 👤 API-5 Followers
app.get('/user/followers/', authenticateToken, async (request, response) => {
  const {username} = request

  const user = await db.get(
    `SELECT user_id FROM user WHERE username='${username}';`,
  )

  const query = `
    SELECT user.name
    FROM follower
    INNER JOIN user ON follower.follower_user_id = user.user_id
    WHERE follower.following_user_id = ${user.user_id};
  `

  const data = await db.all(query)
  response.send(data)
})

// 🧵 API-6 Tweet details
app.get(
  '/tweets/:tweetId/',
  authenticateToken,
  isUserFollowing,
  async (request, response) => {
    const {tweetId} = request.params

    const tweetQuery = `
      SELECT tweet, 
             (SELECT COUNT(*) FROM like WHERE tweet_id = ${tweetId}) AS likes,
             (SELECT COUNT(*) FROM reply WHERE tweet_id = ${tweetId}) AS replies,
             date_time AS dateTime
      FROM tweet
      WHERE tweet_id = ${tweetId};
    `

    const data = await db.get(tweetQuery)
    response.send(data)
  },
)

// ❤️ API-7 Likes
app.get(
  '/tweets/:tweetId/likes/',
  authenticateToken,
  isUserFollowing,
  async (request, response) => {
    const {tweetId} = request.params

    const query = `
      SELECT user.username
      FROM like
      INNER JOIN user ON like.user_id = user.user_id
      WHERE tweet_id = ${tweetId};
    `

    const data = await db.all(query)
    response.send({likes: data.map(each => each.username)})
  },
)

// 💬 API-8 Replies
app.get(
  '/tweets/:tweetId/replies/',
  authenticateToken,
  isUserFollowing,
  async (request, response) => {
    const {tweetId} = request.params

    const query = `
      SELECT user.name, reply.reply
      FROM reply
      INNER JOIN user ON reply.user_id = user.user_id
      WHERE tweet_id = ${tweetId};
    `

    const data = await db.all(query)
    response.send({replies: data})
  },
)

// 🧾 API-9 User Tweets
app.get('/user/tweets/', authenticateToken, async (request, response) => {
  const {username} = request

  const user = await db.get(
    `SELECT user_id FROM user WHERE username='${username}';`,
  )

  const query = `
    SELECT tweet,
           COUNT(DISTINCT like.user_id) AS likes,
           COUNT(DISTINCT reply.reply_id) AS replies,
           date_time AS dateTime
    FROM tweet
    LEFT JOIN like ON tweet.tweet_id = like.tweet_id
    LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id
    WHERE tweet.user_id = ${user.user_id}
    GROUP BY tweet.tweet_id;
  `

  const data = await db.all(query)
  response.send(data)
})

// ✍️ API-10 Create Tweet
app.post('/user/tweets/', authenticateToken, async (request, response) => {
  const {tweet} = request.body
  const {username} = request

  const user = await db.get(
    `SELECT user_id FROM user WHERE username='${username}';`,
  )

  await db.run(
    `INSERT INTO tweet (tweet, user_id) VALUES ('${tweet}', ${user.user_id});`,
  )

  response.send('Created a Tweet')
})

// 🗑️ API-11 Delete Tweet
app.delete(
  '/tweets/:tweetId/',
  authenticateToken,
  async (request, response) => {
    const {tweetId} = request.params
    const {username} = request

    const user = await db.get(
      `SELECT user_id FROM user WHERE username='${username}';`,
    )

    const tweet = await db.get(`SELECT * FROM tweet WHERE tweet_id=${tweetId};`)

    if (tweet.user_id !== user.user_id) {
      response.status(401).send('Invalid Request')
    } else {
      await db.run(`DELETE FROM tweet WHERE tweet_id=${tweetId};`)
      response.send('Tweet Removed')
    }
  },
)

module.exports = app
